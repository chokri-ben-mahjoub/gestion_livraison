-- Vérification de l'adresse e-mail à l'inscription d'une entreprise.

-- Par défaut vérifiée : comptes existants, livreurs créés par leur administrateur et
-- super administrateur. Seule l'inscription publique laisse la valeur vide.
ALTER TABLE users ADD COLUMN email_verified_at timestamptz DEFAULT now();

-- Aucun droit pour app_user : accès uniquement par les fonctions ci-dessous.
CREATE TABLE email_verification_tokens (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_verification_user_idx ON email_verification_tokens (user_id);

CREATE OR REPLACE FUNCTION register_company(p_company text, p_full_name text, p_email text,
                                            p_password_hash text, p_plan_code text)
RETURNS TABLE (company_id uuid, user_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_company uuid;
  v_user    uuid;
  v_plan    integer;
BEGIN
  SELECT id INTO v_plan FROM plans WHERE code = p_plan_code AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Plan inconnu' USING ERRCODE = 'P0001'; END IF;

  INSERT INTO companies (name) VALUES (p_company) RETURNING id INTO v_company;
  INSERT INTO users (company_id, role, full_name, email, password_hash, email_verified_at)
    VALUES (v_company, 'company_admin', p_full_name, p_email, p_password_hash, NULL)
    RETURNING id INTO v_user;
  INSERT INTO subscriptions (company_id, plan_id, status, ends_at)
    VALUES (v_company, v_plan, 'essai', now() + interval '14 days');
  RETURN QUERY SELECT v_company, v_user;
END $$;

DROP FUNCTION auth_find_user(text);
CREATE FUNCTION auth_find_user(p_email text)
RETURNS TABLE (id uuid, company_id uuid, role user_role, full_name text,
               password_hash text, is_active boolean, company_status company_status,
               email_verified boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.company_id, u.role, u.full_name, u.password_hash, u.is_active, c.status,
         u.email_verified_at IS NOT NULL
    FROM users u LEFT JOIN companies c ON c.id = u.company_id
   WHERE lower(u.email) = lower(p_email)
$$;

-- Ne renvoie rien si l'adresse est inconnue, déjà vérifiée, ou a reçu un lien il y a peu.
CREATE FUNCTION auth_request_verification(p_email text, p_token_hash text)
RETURNS TABLE (email text, full_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_user users%ROWTYPE;
BEGIN
  SELECT * INTO v_user FROM users u
   WHERE lower(u.email) = lower(p_email) AND u.is_active AND u.email_verified_at IS NULL
     FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  DELETE FROM email_verification_tokens WHERE expires_at <= now();
  IF EXISTS (SELECT 1 FROM email_verification_tokens t
              WHERE t.user_id = v_user.id AND t.created_at > now() - interval '2 minutes') THEN
    RETURN;
  END IF;
  INSERT INTO email_verification_tokens (token_hash, user_id) VALUES (p_token_hash, v_user.id);
  RETURN QUERY SELECT v_user.email, v_user.full_name;
END $$;

CREATE FUNCTION auth_verify_email(p_token_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user uuid;
BEGIN
  SELECT user_id INTO v_user FROM email_verification_tokens
   WHERE token_hash = p_token_hash AND expires_at > now();
  IF v_user IS NULL THEN RETURN false; END IF;
  UPDATE users SET email_verified_at = now() WHERE id = v_user AND email_verified_at IS NULL;
  DELETE FROM email_verification_tokens WHERE user_id = v_user;
  RETURN true;
END $$;

-- Réinitialiser son mot de passe prouve aussi qu'on reçoit les e-mails de l'adresse.
CREATE OR REPLACE FUNCTION auth_reset_password(p_token_hash text, p_password_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user uuid;
BEGIN
  DELETE FROM password_reset_tokens
   WHERE token_hash = p_token_hash AND expires_at > now()
   RETURNING user_id INTO v_user;
  IF v_user IS NULL THEN RETURN false; END IF;
  UPDATE users SET password_hash = p_password_hash,
                   email_verified_at = COALESCE(email_verified_at, now())
   WHERE id = v_user AND is_active;
  RETURN FOUND;
END $$;

REVOKE EXECUTE ON FUNCTION auth_find_user(text), auth_request_verification(text, text),
  auth_verify_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_user(text), auth_request_verification(text, text),
  auth_verify_email(text) TO app_user;
