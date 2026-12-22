-- Dernière position connue du livreur, pour la carte de suivi. Aucun historique des trajets.

CREATE TABLE driver_positions (
  driver_id   uuid PRIMARY KEY,
  company_id  uuid NOT NULL,
  latitude    double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude   double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, driver_id) REFERENCES drivers (company_id, user_id) ON DELETE CASCADE
);

GRANT SELECT, INSERT, UPDATE, DELETE ON driver_positions TO app_user;
ALTER TABLE driver_positions ENABLE ROW LEVEL SECURITY;
CREATE POLICY positions_own ON driver_positions
  USING (company_id = ctx_company() AND driver_id = ctx_user() AND ctx_role() = 'driver');

-- Suivi public : la position n'est révélée que pendant la livraison de ce colis, et si elle est récente.
CREATE FUNCTION track_position(p_number text)
RETURNS TABLE (latitude double precision, longitude double precision, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.latitude, p.longitude, p.updated_at
    FROM orders o
    JOIN driver_positions p ON p.driver_id = o.driver_id AND p.company_id = o.company_id
    JOIN users u ON u.id = o.driver_id AND u.is_active
   WHERE o.tracking_number = upper(trim(p_number))
     AND o.status = 'en_livraison'
     AND p.updated_at > now() - interval '5 minutes'
$$;
REVOKE ALL ON FUNCTION track_position(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION track_position(text) TO app_user;
