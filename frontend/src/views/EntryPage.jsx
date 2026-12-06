import { useState } from "react";
import { DoorOpen, Eye, Plus, Radio, ShieldQuestion, Sparkles } from "lucide-react";
import { PrimaryButton } from "../components/buttons.jsx";

export function EntryPage({ inviteToken = "", onCreate, onJoin }) {
  const [mode, setMode] = useState("join");
  const [userId, setUserId] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [isGhost, setGhost] = useState(false);
  const [joining, setJoining] = useState(false);
  const hasInvite = Boolean(inviteToken);

  const submit = async (event) => {
    event.preventDefault();
    setJoining(true);
    try {
      if (mode === "create") await onCreate({ userId: userId.trim(), roomCode });
      else await onJoin({ userId: userId.trim(), isGhost, inviteToken });
    } finally {
      setJoining(false);
    }
  };

  return <section className="entry-page">
    <div className="entry-story entry-reveal">
      <div className="brand-mark"><ShieldQuestion size={25}/></div>
      <p className="eyebrow">A tabletop mystery for friends</p>
      <h1>The Word<br/><em>Impostor</em></h1>
      <p className="story-copy">Everyone knows the word. Someone only has a hint. Find them before they find you.</p>
      <div className="card-stack" aria-hidden="true"><span>?</span><span>?</span><span><Sparkles size={28}/></span></div>
    </div>
    <div className="entry-card entry-card-professional entry-reveal-delayed">
      <div className="entry-card-top"><span className="chip"><Radio size={13}/> Live private room</span><span className="mini-dot"/></div>
      <div className="entry-mode-tabs" role="tablist" aria-label="Room access">
        <button type="button" role="tab" aria-selected={mode === "join"} className={mode === "join" ? "active" : ""} onClick={() => setMode("join")}><DoorOpen size={15}/> Join</button>
        <button type="button" role="tab" aria-selected={mode === "create"} className={mode === "create" ? "active" : ""} onClick={() => setMode("create")}><Plus size={15}/> Create</button>
      </div>
      {mode === "join" && !hasInvite ? <>
        <h2>Pull up a chair</h2>
        <p>Open the invite link your host shared with you. No room code or password needed.</p>
      </> : <form onSubmit={submit}>
        <h2>{mode === "create" ? "Set the table" : "Join the room"}</h2>
        <p>{mode === "create" ? "Create a room, then share its guest invite link." : "You were invited to a private table."}</p>
        <label>{mode === "create" ? "Your player name" : "Player name"}<input value={userId} onChange={(event) => setUserId(event.target.value)} placeholder="e.g. Maya" maxLength="20" autoComplete="nickname" /></label>
        {mode === "create" && <label>Room ID<input value={roomCode} onChange={(event) => setRoomCode(event.target.value.toUpperCase())} placeholder="e.g. ROSE7" maxLength="12" autoComplete="off" /></label>}
        {mode === "join" && <button type="button" className={`ghost-choice ${isGhost ? "selected" : ""}`} onClick={() => setGhost(!isGhost)}><Eye size={17}/><span><strong>Join as a Ghost</strong><small>Watch the current round without playing</small></span><span className="check-circle">{isGhost ? "✓" : ""}</span></button>}
        {mode === "create" && <p className="entry-host-note"><ShieldQuestion size={15}/><span>Your host and guest links will be ready after the room opens. Keep the private host link to yourself.</span></p>}
        <PrimaryButton type="submit" disabled={!userId.trim() || (mode === "create" && !roomCode) || joining}>{joining ? "Opening room…" : mode === "create" ? "Create room" : "Join the room"}{mode === "create" ? <Plus size={17}/> : <DoorOpen size={17}/>}</PrimaryButton>
      </form>}
    </div>
  </section>;
}
