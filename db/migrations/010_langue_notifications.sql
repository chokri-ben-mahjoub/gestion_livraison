-- Langue des notifications, propre à chaque appareil.

ALTER TABLE push_subscriptions ADD COLUMN lang text NOT NULL DEFAULT 'fr' CHECK (lang IN ('fr', 'ar'));

-- Ancienne version conservée le temps que la nouvelle API soit déployée.
CREATE FUNCTION save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_lang text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM save_push_subscription(p_endpoint, p_p256dh, p_auth);
  UPDATE push_subscriptions SET lang = p_lang WHERE endpoint = p_endpoint;
END $$;
REVOKE ALL ON FUNCTION save_push_subscription(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION save_push_subscription(text, text, text, text) TO app_user;
