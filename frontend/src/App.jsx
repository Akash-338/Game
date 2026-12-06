import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { sameWordEntryId } from "../../backend/shared/wordEntryId.js";
import { buildPlayerHintCards } from "./hintBoardModel.js";
import { isDiscussionPinned } from "./discussionPanelModel.js";
import { shouldDismissRoomActivity } from "./activityDockModel.js";
import { getBackNavigation } from "./navigationModel.js";
import { formatPublicVoteResult } from "./voteResultModel.js";
import { clearSession, getSocket, safeReadSession, saveSession, send } from "./lib/gameSocket.js";
import { clearRoomAccessFragment, parseRoomAccessFragment, resolveRoomResumeCredentials } from "./roomInviteLinkModel.js";
import { reconcilePlayerSessionMode } from "./playerSessionModel.js";
import { RoomActivityContext } from "./roomActivityContext.js";
import { shouldCloseRoomActivityOnGameTransition } from "./roomActivityTransitionModel.js";
import { EntryPage } from "./views/EntryPage.jsx";
import { Decor } from "./components/Decor.jsx";
import { ErrorToast } from "./components/feedback.jsx";
import "./hint-history.css";
import "./host-reconnect-waiting.css";
import "./late-join.css";
import "./player-hint-cards.css";
import "./role-reveal.css";
import "./voting-discussion.css";
import "./back-navigation.css";
import "./entry-polish.css";
import { BellRing } from "lucide-react";

const loadNamedView = (loader, exportName) => lazy(() => loader().then((module) => ({ default: module[exportName] })));
const PlayerLobby = loadNamedView(() => import("./views/PlayerLobby.jsx"), "PlayerLobby");
const HostDashboard = loadNamedView(() => import("./views/HostDashboard.jsx"), "HostDashboard");
const PlayerGame = loadNamedView(() => import("./views/GameplayViews.jsx"), "PlayerGame");
const Results = loadNamedView(() => import("./views/GameplayViews.jsx"), "Results");
const RoomActivityPanel = loadNamedView(() => import("./views/RoomActivityPanel.jsx"), "RoomActivityPanel");

function playTone(kind = "tap") {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    const context = new AudioContext(); const oscillator = context.createOscillator(); const gain = context.createGain();
    oscillator.frequency.value = kind === "reveal" ? 330 : kind === "alert" ? 220 : 520;
    gain.gain.setValueAtTime(0.05, context.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.17);
    oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + 0.18);
  } catch {}
}
function vibrate(pattern) { if (navigator.vibrate) navigator.vibrate(pattern); }
function App() {
  const [screen, setScreen] = useState("entry");
  const [roomAccess, setRoomAccess] = useState(() => parseRoomAccessFragment(window.location.hash));
  const [identity, setIdentity] = useState(() => {
    const access = parseRoomAccessFragment(window.location.hash);
    return access.joinToken || access.hostToken ? null : safeReadSession();
  });
  const [game, setGame] = useState(null);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState(null);
  const [peekOpen, setPeekOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [hostReconnectDeadline, setHostReconnectDeadline] = useState(null);
  const [roomActivityOpen, setRoomActivityOpen] = useState(false);
  const previousRoom = useRef(null);

  const setFailure = (message) => { setError(message); window.setTimeout(() => setError(""), 4200); };
  const refreshView = (data, currentIdentity = identity) => {
    const nextIdentity = reconcilePlayerSessionMode(currentIdentity, data?.players);
    if (nextIdentity !== identity) { saveSession(nextIdentity); setIdentity(nextIdentity); }
    setGame(data);
    if (nextIdentity?.role === "host" && nextIdentity?.viewMode !== "player") setScreen("host"); else setScreen(data?.room?.status === "revealed" ? "results" : data?.room?.status === "playing" ? "game" : "lobby");
  };

  useEffect(() => {
    if (!identity) return;
    let active = true;
    let socket;
    const removeListeners = () => {
      if (!socket) return;
      socket.off("roomSnapshot", onSnapshot); socket.off("roleAssigned", onAssigned); socket.off("turnChanged", onTurn); socket.off("flashAlert", onFlash); socket.off("nudge", onNudge); socket.off("voteResolved", onVoteResolved); socket.off("kicked", onKicked); socket.off("sessionRestarted", onRestarted); socket.off("roomEnded", onRoomEnded); socket.off("hostReconnectWaiting", onHostReconnectWaiting); socket.off("hostReconnected", onHostReconnected);
    };
    const onSnapshot = (data) => refreshView(data);
    const onAssigned = () => { vibrate([35, 35, 45]); if (soundEnabled && !game?.room?.soundMuted) playTone("tap"); };
    const onTurn = ({ playerId }) => { if (playerId === identity?.playerId) { vibrate([55, 35, 55]); if (soundEnabled && !game?.room?.soundMuted) playTone("tap"); } };
    const onFlash = (event) => { setFlash(event); vibrate([90, 50, 90]); if (soundEnabled && !game?.room?.soundMuted) playTone("alert"); window.setTimeout(() => setFlash(null), 4000); };
    const onNudge = (event) => { setFlash({ ...event, message: "The host nudged you — your turn is waiting." }); vibrate([120, 50, 120, 50, 120]); window.setTimeout(() => setFlash(null), 3500); };
    const onVoteResolved = (event) => {
      const message = formatPublicVoteResult(event);
      if (!message) return;
      setFlash({ type: "vote-result", message });
      vibrate([100, 55, 100]);
      if (soundEnabled && !game?.room?.soundMuted) playTone("alert");
      window.setTimeout(() => setFlash(null), 5200);
    };
    const onKicked = () => { setHostReconnectDeadline(null); clearSession(); setIdentity(null); setGame(null); setScreen("entry"); setFailure("The host removed you from this room."); };
    const onRestarted = () => { setHostReconnectDeadline(null); clearSession(); setIdentity(null); setGame(null); setScreen("entry"); };
    const onRoomEnded = ({ message } = {}) => { setHostReconnectDeadline(null); clearSession(); setIdentity(null); setGame(null); setScreen("entry"); setFailure(message || "The host ended this room."); };
    const onHostReconnectWaiting = ({ deadline } = {}) => setHostReconnectDeadline(Number(deadline) || Date.now() + 20_000);
    const onHostReconnected = () => setHostReconnectDeadline(null);
    getSocket().then((client) => {
      if (!active) return;
      socket = client;
      socket.on("roomSnapshot", onSnapshot); socket.on("roleAssigned", onAssigned); socket.on("turnChanged", onTurn); socket.on("flashAlert", onFlash); socket.on("nudge", onNudge); socket.on("voteResolved", onVoteResolved); socket.on("kicked", onKicked); socket.on("sessionRestarted", onRestarted); socket.on("roomEnded", onRoomEnded); socket.on("hostReconnectWaiting", onHostReconnectWaiting); socket.on("hostReconnected", onHostReconnected);
    }).catch(() => {});
    return () => { active = false; removeListeners(); };
  }, [identity?.playerId, identity?.role, identity?.isGhost, soundEnabled, game?.room?.soundMuted]);

  useEffect(() => {
    const currentRoom = game?.room ? { status: game.room.status, gamePhase: game.room.gamePhase } : null;
    if (shouldCloseRoomActivityOnGameTransition(previousRoom.current, currentRoom)) {
      setRoomActivityOpen(false);
    }
    previousRoom.current = currentRoom;
  }, [game?.room?.status, game?.room?.gamePhase]);

  useEffect(() => {
    const access = parseRoomAccessFragment(window.location.hash);
    const saved = safeReadSession();
    const { hostToken, playerSessionToken } = resolveRoomResumeCredentials(access, saved);
    if (!hostToken && !playerSessionToken) {
      if (access.joinToken) setIdentity(null);
      return;
    }
    let active = true;
    let socket;
    const resume = async () => {
      if (!active) return;
      try {
        if (hostToken) {
          const response = await send("resumeHost", { hostToken, sessionToken: saved?.hostToken === hostToken ? saved.sessionToken : null, inviteToken: access.inviteToken || (saved?.hostToken === hostToken ? saved.inviteToken : "") }); if (!active) return;
          const next = { ...(saved?.hostToken === hostToken ? saved : {}), role: "host", hostToken, inviteToken: response.inviteToken, viewMode: saved?.hostToken === hostToken ? saved.viewMode : "host", roomCode: response.roomCode, playerId: response.playerId || saved?.playerId || null, sessionToken: response.sessionToken || saved?.sessionToken || null, userId: response.userId || saved?.userId || null, isGhost: response.isGhost ?? saved?.isGhost ?? false };
          clearRoomAccessFragment(); setRoomAccess({ joinToken: "", hostToken: "", inviteToken: "" }); saveSession(next); setIdentity(next); refreshView(response.snapshot, next);
          if (next.viewMode === "player" && next.playerId) await send("setHostViewMode", { hostToken: next.hostToken, mode: "player" });
        } else if (playerSessionToken) {
          const response = await send("resumePlayer", { sessionToken: playerSessionToken }); if (!active) return;
          const next = { role: "player", userId: response.userId || saved.userId, roomCode: response.roomCode, sessionToken: response.sessionToken, playerId: response.playerId, isGhost: Boolean(response.isGhost) }; saveSession(next); setIdentity(next); refreshView(response.snapshot, next);
        }
      } catch (error) { if (active) { clearRoomAccessFragment(); setRoomAccess({ joinToken: "", hostToken: "", inviteToken: "" }); clearSession(); setIdentity(null); setFailure(error.message || "Could not reopen the room."); } }
    };
    getSocket().then((client) => {
      if (!active) return;
      socket = client;
      if (socket.connected) resume(); else socket.once("connect", resume);
    }).catch(() => { if (active) { clearSession(); setIdentity(null); } });
    return () => { active = false; socket?.off("connect", resume); };
  }, []);

  const setHostSession = (response) => {
    const next = { role: "host", hostToken: response.hostToken, inviteToken: response.inviteToken, viewMode: "host", roomCode: response.roomCode, playerId: response.playerId || null, sessionToken: response.sessionToken || null, userId: response.userId || null, isGhost: Boolean(response.isGhost) };
    clearRoomAccessFragment(); setRoomAccess({ joinToken: "", hostToken: "", inviteToken: "" }); saveSession(next); setIdentity(next); refreshView(response.snapshot, next);
  };
  const enterCreate = async ({ userId, roomCode }) => { try { const response = await send("createRoom", { userId, hostUserId: userId, roomCode }); setHostSession(response); if (soundEnabled) playTone("tap"); } catch (err) { setFailure(err.message); } };
  const enterPlayer = async ({ userId, inviteToken, isGhost }) => {
    try {
      const response = await send("joinRoomByInvite", { userId, inviteToken, isGhost });
      const next = { role: "player", userId, roomCode: response.roomCode, sessionToken: response.sessionToken, playerId: response.playerId, isGhost: response.isGhost };
      clearRoomAccessFragment(); setRoomAccess({ joinToken: "", hostToken: "", inviteToken: "" }); saveSession(next); setIdentity(next); refreshView(response.snapshot, next); if (soundEnabled) playTone("tap");
    } catch (err) { setFailure(err.message); }
  };
  const leave = () => { if (identity?.role === "player" && identity.sessionToken) void getSocket().then((socket) => { if (socket.connected) socket.emit("leaveRoom", { sessionToken: identity.sessionToken }); }).catch(() => {}); clearSession(); setIdentity(null); setGame(null); setScreen("entry"); setPeekOpen(false); setRoomActivityOpen(false); };
  const endHostedRoom = async () => { try { if (identity?.hostToken) await send("endRoom", { hostToken: identity.hostToken }); } catch (error) { setFailure(error.message); } finally { leave(); } };
  const switchHostView = async (viewMode) => { try { await send("setHostViewMode", { hostToken: identity.hostToken, mode: viewMode }); const next = { ...identity, viewMode }; saveSession(next); setIdentity(next); setScreen(viewMode === "host" ? "host" : game?.room?.status === "revealed" ? "results" : game?.room?.status === "playing" ? "game" : "lobby"); } catch (error) { setFailure(error.message); } };

  return <RoomActivityContext.Provider value={{ open: roomActivityOpen, setOpen: setRoomActivityOpen }}><main className="app-shell">
    <Decor />
    <ErrorToast error={error} onClose={() => setError("")} />
    {flash && <div className="flash-alert flash-alert-enter" role="status" aria-live="polite"><BellRing size={30}/><strong>{flash.message}</strong></div>}
    <Suspense fallback={<div className="screen-loading" role="status" aria-live="polite">Loading…</div>}>
      {!identity || screen === "entry" ? <EntryPage inviteToken={roomAccess.joinToken} onCreate={enterCreate} onJoin={enterPlayer} /> : identity.role === "host" && identity.viewMode !== "player" ? <HostDashboard game={game} hostToken={identity.hostToken} onLeave={endHostedRoom} onSwitchToPlayer={identity.playerId ? () => switchHostView("player") : null} peekOpen={peekOpen} setPeekOpen={setPeekOpen} soundEnabled={soundEnabled} setSoundEnabled={setSoundEnabled} fail={setFailure} /> : screen === "lobby" ? <PlayerLobby game={game} identity={identity} fail={setFailure} onLeave={identity.role === "host" ? endHostedRoom : leave} hostReconnectDeadline={hostReconnectDeadline} onSwitchToHost={identity.role === "host" ? () => switchHostView("host") : null} /> : screen === "results" ? <Results game={game} identity={identity} onLeave={identity.role === "host" ? endHostedRoom : leave} hostReconnectDeadline={hostReconnectDeadline} onSwitchToHost={identity.role === "host" ? () => switchHostView("host") : null} /> : <PlayerGame game={game} identity={identity} fail={setFailure} onLeave={identity.role === "host" ? endHostedRoom : leave} hostReconnectDeadline={hostReconnectDeadline} onSwitchToHost={identity.role === "host" ? () => switchHostView("host") : null} />}
    </Suspense>
    {identity && game && <Suspense fallback={null}><RoomActivityPanel game={game} identity={identity} fail={setFailure}/></Suspense>}
  </main></RoomActivityContext.Provider>;
}


export default App;
