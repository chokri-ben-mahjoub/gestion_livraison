-- Photo prise par le livreur à la remise du colis.

CREATE TABLE delivery_photos (
  order_id    uuid PRIMARY KEY,
  company_id  uuid NOT NULL,
  driver_id   uuid NOT NULL,
  image       bytea NOT NULL CHECK (octet_length(image) <= 600000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, order_id) REFERENCES orders (company_id, id) ON DELETE CASCADE,
  FOREIGN KEY (company_id, driver_id) REFERENCES drivers (company_id, user_id)
);

-- Pendant la livraison la photo peut être reprise ; une fois le colis livré, elle est définitive.
CREATE FUNCTION check_delivery_photo() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  state order_status;
BEGIN
  SELECT status INTO state FROM orders WHERE id = NEW.order_id;
  IF state IS NULL OR state NOT IN ('en_livraison', 'livree') OR (TG_OP = 'UPDATE' AND state = 'livree') THEN
    RAISE EXCEPTION 'Photo impossible' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER delivery_photos_check BEFORE INSERT OR UPDATE ON delivery_photos
  FOR EACH ROW EXECUTE FUNCTION check_delivery_photo();

-- La photo d'une tentative ratée ne doit pas passer pour la preuve de la suivante.
CREATE FUNCTION drop_failed_photo() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM delivery_photos WHERE order_id = NEW.id;
  RETURN NULL;
END $$;
CREATE TRIGGER orders_drop_failed_photo AFTER UPDATE OF status ON orders
  FOR EACH ROW WHEN (NEW.status = 'echec') EXECUTE FUNCTION drop_failed_photo();

GRANT SELECT, INSERT, UPDATE ON delivery_photos TO app_user;
ALTER TABLE delivery_photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY photos_admin_read ON delivery_photos FOR SELECT
  USING (company_id = ctx_company() AND ctx_role() = 'company_admin');
-- Le livreur n'accède qu'aux photos des commandes qui lui sont confiées.
CREATE POLICY photos_driver_read ON delivery_photos FOR SELECT
  USING (company_id = ctx_company()
    AND EXISTS (SELECT 1 FROM orders o WHERE o.id = order_id AND o.driver_id = ctx_user()));
CREATE POLICY photos_driver_add ON delivery_photos FOR INSERT
  WITH CHECK (company_id = ctx_company() AND driver_id = ctx_user()
    AND EXISTS (SELECT 1 FROM orders o WHERE o.id = order_id AND o.driver_id = ctx_user()));
CREATE POLICY photos_driver_replace ON delivery_photos FOR UPDATE
  USING (company_id = ctx_company()
    AND EXISTS (SELECT 1 FROM orders o WHERE o.id = order_id AND o.driver_id = ctx_user()))
  WITH CHECK (company_id = ctx_company() AND driver_id = ctx_user());
