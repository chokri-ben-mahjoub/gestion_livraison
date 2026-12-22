-- Un livreur déjà actif reste modifiable même si l'entreprise dépasse la limite
-- (par exemple après le passage à un plan inférieur).
CREATE OR REPLACE FUNCTION enforce_plan_limit() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  lim_drivers integer;
  lim_orders  integer;
  used        integer;
BEGIN
  IF TG_TABLE_NAME = 'users' AND TG_OP = 'UPDATE' THEN
    IF OLD.role = 'driver' AND OLD.is_active THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT p.max_drivers, p.max_orders_per_month INTO lim_drivers, lim_orders
    FROM subscriptions s JOIN plans p ON p.id = s.plan_id
   WHERE s.company_id = NEW.company_id
     AND s.status IN ('essai', 'active')
     AND (s.ends_at IS NULL OR s.ends_at > now())
     FOR UPDATE OF s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aucun abonnement en cours' USING ERRCODE = 'P0001';
  END IF;

  IF TG_TABLE_NAME = 'users' THEN
    SELECT count(*) INTO used FROM users
     WHERE company_id = NEW.company_id AND role = 'driver' AND is_active AND id <> NEW.id;
    IF used >= lim_drivers THEN
      RAISE EXCEPTION 'Limite de livreurs du plan atteinte' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    SELECT count(*) INTO used FROM orders
     WHERE company_id = NEW.company_id AND created_at >= date_trunc('month', now());
    IF used >= lim_orders THEN
      RAISE EXCEPTION 'Limite mensuelle de commandes atteinte' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
