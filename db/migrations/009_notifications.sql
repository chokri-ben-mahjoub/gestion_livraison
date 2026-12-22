-- Appareils des livreurs qui ont accepté les notifications.

CREATE TABLE push_subscriptions (
  endpoint    text PRIMARY KEY,
  company_id  uuid NOT NULL,
  user_id     uuid NOT NULL,
  p256dh      text NOT NULL,
  auth        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, user_id) REFERENCES drivers (company_id, user_id) ON DELETE CASCADE
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);

GRANT SELECT, DELETE ON push_subscriptions TO app_user;
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
-- Le livreur gère ses appareils ; l'administrateur les lit pour notifier et retire ceux qui ont expiré.
CREATE POLICY push_access ON push_subscriptions
  USING (company_id = ctx_company() AND (user_id = ctx_user() OR ctx_role() = 'company_admin'));

-- Un téléphone partagé change de livreur : l'ancien abonnement, invisible pour lui, doit disparaître.
CREATE FUNCTION save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF ctx_role() IS DISTINCT FROM 'driver' THEN
    RAISE EXCEPTION 'Réservé aux livreurs' USING ERRCODE = 'insufficient_privilege';
  END IF;
  DELETE FROM push_subscriptions WHERE endpoint = p_endpoint;
  INSERT INTO push_subscriptions (endpoint, company_id, user_id, p256dh, auth)
  VALUES (p_endpoint, ctx_company(), ctx_user(), p_p256dh, p_auth);
END $$;
REVOKE ALL ON FUNCTION save_push_subscription(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION save_push_subscription(text, text, text) TO app_user;
