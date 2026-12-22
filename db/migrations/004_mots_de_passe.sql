-- Changement et réinitialisation des mots de passe.

-- Incrémentée à chaque changement : les jetons d'accès antérieurs sont alors refusés.
ALTER TABLE users ADD COLUMN password_version integer NOT NULL DEFAULT 0;

-- Aucun droit pour app_user : accès uniquement par les fonctions ci-dessous.
CREATE TABLE password_reset_tokens (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL DEFAULT now() + interval '1 hour',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_reset_user_idx ON password_reset_tokens (user_id);

-- Quelle que soit l'origine du changement, les sessions et les liens en attente sont supprimés.
CREATE FUNCTION on_password_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  NEW.password_version := OLD.password_version + 1;
  DELETE FROM refresh_tokens WHERE user_id = NEW.id;
  DELETE FROM password_reset_tokens WHERE user_id = NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER users_password BEFORE UPDATE OF password_hash ON users
  FOR EACH ROW WHEN (NEW.password_hash IS DISTINCT FROM OLD.password_hash)
  EXECUTE FUNCTION on_password_change();

DROP FUNCTION auth_get_user(uuid);
CREATE FUNCTION auth_get_user(p_id uuid)
RETURNS TABLE (id uuid, company_id uuid, role user_role, full_name text, email text,
               is_active boolean, company_status company_status, password_version integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.company_id, u.role, u.full_name, u.email, u.is_active, c.status, u.password_version
    FROM users u LEFT JOIN companies c ON c.id = u.company_id
   WHERE u.id = p_id
$$;

-- Ne renvoie rien si le compte n'existe pas, est désactivé, ou a reçu un lien il y a peu.
CREATE FUNCTION auth_request_reset(p_email text, p_token_hash text)
RETURNS TABLE (email text, full_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_user users%ROWTYPE;
BEGIN
  SELECT * INTO v_user FROM users u
   WHERE lower(u.email) = lower(p_email) AND u.is_active FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  DELETE FROM password_reset_tokens WHERE expires_at <= now();
  IF EXISTS (SELECT 1 FROM password_reset_tokens t
              WHERE t.user_id = v_user.id AND t.created_at > now() - interval '2 minutes') THEN
    RETURN;
  END IF;
  INSERT INTO password_reset_tokens (token_hash, user_id) VALUES (p_token_hash, v_user.id);
  RETURN QUERY SELECT v_user.email, v_user.full_name;
END $$;

CREATE FUNCTION auth_reset_password(p_token_hash text, p_password_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user uuid;
BEGIN
  DELETE FROM password_reset_tokens
   WHERE token_hash = p_token_hash AND expires_at > now()
   RETURNING user_id INTO v_user;
  IF v_user IS NULL THEN RETURN false; END IF;
  UPDATE users SET password_hash = p_password_hash WHERE id = v_user AND is_active;
  RETURN FOUND;
END $$;

-- Uniquement son propre compte (contexte positionné par l'API).
CREATE FUNCTION auth_change_password(p_password_hash text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE users SET password_hash = p_password_hash WHERE id = ctx_user()
$$;

REVOKE EXECUTE ON FUNCTION auth_get_user(uuid), auth_request_reset(text, text),
  auth_reset_password(text, text), auth_change_password(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_get_user(uuid), auth_request_reset(text, text),
  auth_reset_password(text, text), auth_change_password(text) TO app_user;
