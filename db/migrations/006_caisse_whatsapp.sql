-- Caisse par livreur et indicatif téléphonique pour WhatsApp.

ALTER TABLE companies ADD COLUMN dial_code text CHECK (dial_code ~ '^[1-9][0-9]{0,3}$');

-- Argent remis par un livreur à son entreprise. Jamais modifié après coup.
CREATE TABLE cash_remittances (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  driver_id    uuid NOT NULL,
  amount       numeric(12,3) NOT NULL CHECK (amount > 0),
  order_count  integer NOT NULL CHECK (order_count > 0),
  received_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id),
  FOREIGN KEY (company_id, driver_id) REFERENCES drivers (company_id, user_id)
);
CREATE INDEX cash_remittances_company_idx ON cash_remittances (company_id, created_at DESC);

ALTER TABLE orders ADD COLUMN remittance_id uuid;
ALTER TABLE orders ADD CONSTRAINT orders_remittance_fk
  FOREIGN KEY (company_id, remittance_id) REFERENCES cash_remittances (company_id, id);
CREATE INDEX orders_to_remit_idx ON orders (company_id, driver_id)
  WHERE status = 'livree' AND remittance_id IS NULL AND amount_to_collect > 0;

-- Le livreur peut modifier ses commandes (statut) : il ne doit pas pouvoir se déclarer quitte.
CREATE FUNCTION protect_remittance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.remittance_id IS DISTINCT FROM OLD.remittance_id THEN
    IF current_user = 'app_user' AND ctx_role() <> 'company_admin' THEN
      RAISE EXCEPTION 'Encaissement réservé à l’administrateur' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF OLD.remittance_id IS NOT NULL OR NEW.status <> 'livree' THEN
      RAISE EXCEPTION 'Encaissement impossible' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_remittance BEFORE UPDATE OF remittance_id ON orders
  FOR EACH ROW EXECUTE FUNCTION protect_remittance();

GRANT SELECT, INSERT ON cash_remittances TO app_user;
ALTER TABLE cash_remittances ENABLE ROW LEVEL SECURITY;
CREATE POLICY remittances_admin ON cash_remittances
  USING (company_id = ctx_company() AND ctx_role() = 'company_admin');
CREATE POLICY remittances_driver_read ON cash_remittances FOR SELECT
  USING (company_id = ctx_company() AND driver_id = ctx_user());
