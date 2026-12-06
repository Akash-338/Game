ALTER TABLE public.rooms ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE public.rooms ADD COLUMN IF NOT EXISTS invite_token_hash TEXT;
UPDATE public.rooms SET password_hash = NULL WHERE password_hash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS rooms_invite_token_hash_idx
  ON public.rooms(invite_token_hash)
  WHERE invite_token_hash IS NOT NULL;

DROP FUNCTION IF EXISTS public.word_impostor_create_room(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT);

CREATE OR REPLACE FUNCTION public.word_impostor_create_room(
  p_operation_id TEXT,
  p_room_id TEXT,
  p_room_code TEXT,
  p_invite_token_hash TEXT,
  p_host_user_id TEXT,
  p_host_token TEXT,
  p_created_at BIGINT,
  p_creator_player_id TEXT DEFAULT NULL,
  p_creator_user_id TEXT DEFAULT NULL,
  p_creator_session_token TEXT DEFAULT NULL,
  p_creator_avatar_id TEXT DEFAULT NULL,
  p_creator_avatar_color TEXT DEFAULT NULL,
  p_creator_joined_at BIGINT DEFAULT NULL,
  p_event_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing JSONB;
  v_result JSONB;
BEGIN
  SELECT result INTO v_existing
  FROM public.game_operation_results
  WHERE operation_id = p_operation_id;

  IF FOUND THEN
    RETURN v_existing || jsonb_build_object('replayed', TRUE);
  END IF;

  IF p_invite_token_hash IS NULL OR p_invite_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'room invite is invalid';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_room_code, 0));

  IF EXISTS (SELECT 1 FROM public.rooms WHERE room_code = p_room_code) THEN
    RAISE EXCEPTION 'that room id already exists' USING ERRCODE = '23505';
  END IF;

  IF p_creator_player_id IS NOT NULL AND (
    p_creator_user_id IS NULL OR p_creator_session_token IS NULL OR
    p_creator_avatar_id IS NULL OR p_creator_avatar_color IS NULL OR
    p_creator_joined_at IS NULL
  ) THEN
    RAISE EXCEPTION 'creator player details are incomplete';
  END IF;

  INSERT INTO public.rooms (
    id, room_code, invite_token_hash, host_user_id, host_token, created_at, updated_at
  ) VALUES (
    p_room_id, p_room_code, p_invite_token_hash, p_host_user_id, p_host_token, p_created_at, p_created_at
  );

  IF p_creator_player_id IS NOT NULL THEN
    INSERT INTO public.players (
      id, room_id, user_id, session_token, avatar_id, avatar_color, is_ghost, turn_position, joined_at
    ) VALUES (
      p_creator_player_id, p_room_id, p_creator_user_id, p_creator_session_token,
      p_creator_avatar_id, p_creator_avatar_color, FALSE, 0, p_creator_joined_at
    );
  END IF;

  INSERT INTO public.room_word_packs (room_id, pack_id, enabled)
  SELECT p_room_id, pack_id, TRUE
  FROM public.word_packs;

  IF p_event_id IS NOT NULL THEN
    INSERT INTO public.game_events (id, room_id, round_id, type, message, meta, created_at)
    VALUES (
      p_event_id,
      p_room_id,
      NULL,
      'room_created',
      CASE WHEN p_creator_player_id IS NULL THEN 'The host opened the table.' ELSE p_creator_user_id || ' opened the table as host and player.' END,
      jsonb_build_object('operationId', p_operation_id),
      p_created_at
    );
  END IF;

  v_result := jsonb_build_object(
    'roomId', p_room_id,
    'roomCode', p_room_code,
    'hostToken', p_host_token,
    'creatorPlayerId', p_creator_player_id,
    'replayed', FALSE
  );

  INSERT INTO public.game_operation_results (operation_id, room_id, operation_type, result, created_at)
  VALUES (p_operation_id, p_room_id, 'create_room', v_result, p_created_at);

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.word_impostor_ensure_room_invite(
  p_host_token TEXT,
  p_invite_token_hash TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_stored_hash TEXT;
BEGIN
  IF p_invite_token_hash IS NULL OR p_invite_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'room invite is invalid';
  END IF;

  UPDATE public.rooms
  SET invite_token_hash = p_invite_token_hash
  WHERE host_token = p_host_token AND invite_token_hash IS NULL
  RETURNING invite_token_hash INTO v_stored_hash;

  IF FOUND THEN
    RETURN TRUE;
  END IF;

  SELECT invite_token_hash INTO v_stored_hash
  FROM public.rooms
  WHERE host_token = p_host_token;

  RETURN v_stored_hash = p_invite_token_hash;
END;
$$;

REVOKE ALL ON FUNCTION public.word_impostor_create_room(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.word_impostor_create_room(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.word_impostor_ensure_room_invite(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.word_impostor_ensure_room_invite(TEXT, TEXT) TO service_role;
