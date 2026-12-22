-- Schéma initial : application SaaS de gestion de livraison (PostgreSQL 15+).
-- Exécuté par le propriétaire de la base. L'API se connecte avec « app_user »,
-- soumis à la sécurité par ligne (RLS).


DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN;  -- LOGIN et mot de passe définis au déploiement
  END IF;
END $$;

-- ---------- Types ----------
CREATE TYPE user_role AS ENUM ('super_admin', 'company_admin', 'driver');
CREATE TYPE company_status AS ENUM ('active', 'suspendue');
CREATE TYPE subscription_status AS ENUM ('essai', 'active', 'expiree', 'annulee');
CREATE TYPE order_status AS ENUM (
  'en_attente', 'assignee', 'recuperee', 'en_livraison',
  'livree', 'echec', 'retournee', 'annulee'
);

-- ---------- Contexte de la requête (positionné par l'API, par transaction) ----------
CREATE FUNCTION ctx_company() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.company_id', true), '')::uuid $$;
CREATE FUNCTION ctx_user() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;
CREATE FUNCTION ctx_role() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT COALESCE(current_setting('app.role', true), '') $$;

-- ---------- Tables ----------
CREATE TABLE plans (
  id                    serial PRIMARY KEY,
  code                  text NOT NULL UNIQUE,
  name                  text NOT NULL,
  price_monthly         numeric(10,3) NOT NULL CHECK (price_monthly >= 0),
  max_drivers           integer CHECK (max_drivers > 0),           -- NULL = illimité
  max_orders_per_month  integer CHECK (max_orders_per_month > 0),  -- NULL = illimité
  is_active             boolean NOT NULL DEFAULT true
);

CREATE TABLE companies (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  phone       text,
  address     text,
  currency    char(3) NOT NULL DEFAULT 'EUR',
  status      company_status NOT NULL DEFAULT 'active',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  plan_id     integer NOT NULL REFERENCES plans(id),
  status      subscription_status NOT NULL DEFAULT 'essai',
  starts_at   timestamptz NOT NULL DEFAULT now(),
  ends_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
-- Un seul abonnement courant par entreprise ; les anciens restent en historique.
CREATE UNIQUE INDEX subscriptions_current_uq ON subscriptions (company_id)
  WHERE status IN ('essai', 'active');

CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid REFERENCES companies(id) ON DELETE CASCADE,
  role           user_role NOT NULL,
  full_name      text NOT NULL,
  email          text NOT NULL,
  phone          text,
  password_hash  text NOT NULL,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id),
  CHECK ((role = 'super_admin') = (company_id IS NULL))
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));

CREATE TABLE drivers (
  user_id        uuid PRIMARY KEY,
  company_id     uuid NOT NULL,
  vehicle_type   text,
  vehicle_plate  text,
  zone           text,
  is_available   boolean NOT NULL DEFAULT true,
  UNIQUE (company_id, user_id),
  FOREIGN KEY (company_id, user_id) REFERENCES users (company_id, id) ON DELETE CASCADE
);

CREATE TABLE orders (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id         uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  tracking_number    text NOT NULL UNIQUE
                     DEFAULT 'LV' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  status             order_status NOT NULL DEFAULT 'en_attente',
  driver_id          uuid,
  recipient_name     text NOT NULL,
  recipient_phone    text NOT NULL,
  pickup_address     text NOT NULL,
  delivery_address   text NOT NULL,
  delivery_city      text NOT NULL,
  package_details    text,
  amount_to_collect  numeric(10,3) NOT NULL DEFAULT 0 CHECK (amount_to_collect >= 0),
  delivery_fee       numeric(10,3) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  scheduled_date     date,
  notes              text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  delivered_at       timestamptz,
  UNIQUE (company_id, id),
  -- Clé composite : impossible d'affecter le livreur d'une autre entreprise.
  FOREIGN KEY (company_id, driver_id) REFERENCES drivers (company_id, user_id),
  CHECK (status = 'annulee' OR (status = 'en_attente') = (driver_id IS NULL))
);
CREATE INDEX orders_company_status_idx ON orders (company_id, status, created_at DESC);
CREATE INDEX orders_company_created_idx ON orders (company_id, created_at DESC);
CREATE INDEX orders_driver_idx ON orders (driver_id, status);

CREATE TABLE order_status_history (
  id          bigserial PRIMARY KEY,
  company_id  uuid NOT NULL,
  order_id    uuid NOT NULL,
  status      order_status NOT NULL,
  note        text,
  changed_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  changed_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, order_id) REFERENCES orders (company_id, id) ON DELETE CASCADE
);
CREATE INDEX history_order_idx ON order_status_history (order_id, changed_at);

CREATE TABLE refresh_tokens (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL
);

-- ---------- Règles métier ----------
CREATE FUNCTION check_order_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('en_attente', 'assignee') THEN
      RAISE EXCEPTION 'Statut initial invalide : %', NEW.status USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  NEW.updated_at := now();
  IF NEW.status <> OLD.status THEN
    IF NOT (CASE OLD.status
      WHEN 'en_attente'   THEN NEW.status IN ('assignee', 'annulee')
      WHEN 'assignee'     THEN NEW.status IN ('recuperee', 'en_attente', 'annulee')
      WHEN 'recuperee'    THEN NEW.status IN ('en_livraison', 'retournee')
      WHEN 'en_livraison' THEN NEW.status IN ('livree', 'echec')
      WHEN 'echec'        THEN NEW.status IN ('en_livraison', 'retournee')
      ELSE false
    END) THEN
      RAISE EXCEPTION 'Transition interdite : % vers %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'livree' THEN NEW.delivered_at := now(); END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_transition BEFORE INSERT OR UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION check_order_transition();

CREATE FUNCTION log_order_status() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status <> OLD.status THEN
    INSERT INTO order_status_history (company_id, order_id, status, note, changed_by)
    VALUES (NEW.company_id, NEW.id, NEW.status,
            NULLIF(current_setting('app.status_note', true), ''), ctx_user());
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER orders_history AFTER INSERT OR UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION log_order_status();

-- Limites du plan. Le verrou sur l'abonnement évite les dépassements concurrents.
CREATE FUNCTION enforce_plan_limit() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  lim_drivers integer;
  lim_orders  integer;
  used        integer;
BEGIN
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
CREATE TRIGGER users_plan_limit BEFORE INSERT OR UPDATE OF is_active, role ON users
  FOR EACH ROW WHEN (NEW.role = 'driver' AND NEW.is_active)
  EXECUTE FUNCTION enforce_plan_limit();
CREATE TRIGGER orders_plan_limit BEFORE INSERT ON orders
  FOR EACH ROW EXECUTE FUNCTION enforce_plan_limit();

-- Seul le super administrateur peut suspendre ou réactiver une entreprise.
CREATE FUNCTION protect_company_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> OLD.status AND current_user = 'app_user' AND ctx_role() <> 'super_admin' THEN
    RAISE EXCEPTION 'Modification du statut réservée au super administrateur'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER companies_status BEFORE UPDATE ON companies
  FOR EACH ROW EXECUTE FUNCTION protect_company_status();

-- ---------- Accès hors contexte d'entreprise (fonctions contrôlées) ----------
CREATE FUNCTION auth_find_user(p_email text)
RETURNS TABLE (id uuid, company_id uuid, role user_role, full_name text,
               password_hash text, is_active boolean, company_status company_status)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.company_id, u.role, u.full_name, u.password_hash, u.is_active, c.status
    FROM users u LEFT JOIN companies c ON c.id = u.company_id
   WHERE lower(u.email) = lower(p_email)
$$;

-- Inscription : entreprise + administrateur + essai de 14 jours, en une transaction.
CREATE FUNCTION register_company(p_company text, p_full_name text, p_email text,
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
  INSERT INTO users (company_id, role, full_name, email, password_hash)
    VALUES (v_company, 'company_admin', p_full_name, p_email, p_password_hash)
    RETURNING id INTO v_user;
  INSERT INTO subscriptions (company_id, plan_id, status, ends_at)
    VALUES (v_company, v_plan, 'essai', now() + interval '14 days');
  RETURN QUERY SELECT v_company, v_user;
END $$;

-- Suivi public : aucune donnée personnelle ni note interne.
CREATE FUNCTION track_order(p_number text)
RETURNS TABLE (tracking_number text, company_name text, delivery_city text,
               status order_status, changed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT o.tracking_number, c.name, o.delivery_city, h.status, h.changed_at
    FROM orders o
    JOIN companies c ON c.id = o.company_id
    JOIN order_status_history h ON h.order_id = o.id
   WHERE o.tracking_number = upper(trim(p_number))
   ORDER BY h.changed_at, h.id
$$;

-- Consommation par entreprise : des compteurs, jamais le détail des commandes.
CREATE FUNCTION platform_usage()
RETURNS TABLE (company_id uuid, active_drivers bigint, orders_this_month bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.id,
         (SELECT count(*) FROM users u
           WHERE u.company_id = c.id AND u.role = 'driver' AND u.is_active),
         (SELECT count(*) FROM orders o
           WHERE o.company_id = c.id AND o.created_at >= date_trunc('month', now()))
    FROM companies c
   WHERE ctx_role() = 'super_admin'
$$;

-- ---------- Droits ----------
REVOKE EXECUTE ON FUNCTION auth_find_user(text), register_company(text,text,text,text,text),
  track_order(text), platform_usage() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_user(text), register_company(text,text,text,text,text),
  track_order(text), platform_usage() TO app_user;

GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE ON plans, companies, subscriptions, users, drivers, orders TO app_user;
GRANT SELECT ON order_status_history TO app_user;
GRANT SELECT, INSERT, DELETE ON refresh_tokens TO app_user;
GRANT USAGE ON SEQUENCE plans_id_seq TO app_user;

-- ---------- Sécurité par ligne ----------
ALTER TABLE plans                ENABLE ROW LEVEL SECURITY;
ALTER TABLE companies            ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions        ENABLE ROW LEVEL SECURITY;
ALTER TABLE users                ENABLE ROW LEVEL SECURITY;
ALTER TABLE drivers              ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders               ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_status_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY plans_read  ON plans FOR SELECT USING (true);
CREATE POLICY plans_super ON plans USING (ctx_role() = 'super_admin');

CREATE POLICY companies_super ON companies USING (ctx_role() = 'super_admin');
CREATE POLICY companies_read  ON companies FOR SELECT USING (id = ctx_company());
CREATE POLICY companies_edit  ON companies FOR UPDATE
  USING (id = ctx_company() AND ctx_role() = 'company_admin');

CREATE POLICY subscriptions_super ON subscriptions USING (ctx_role() = 'super_admin');
CREATE POLICY subscriptions_read  ON subscriptions FOR SELECT USING (company_id = ctx_company());

CREATE POLICY users_super ON users USING (ctx_role() = 'super_admin');
CREATE POLICY users_admin ON users
  USING (company_id = ctx_company() AND ctx_role() = 'company_admin');
CREATE POLICY users_self  ON users FOR SELECT USING (id = ctx_user());

CREATE POLICY drivers_admin ON drivers
  USING (company_id = ctx_company() AND ctx_role() = 'company_admin');
CREATE POLICY drivers_self  ON drivers
  USING (company_id = ctx_company() AND user_id = ctx_user());

CREATE POLICY orders_admin  ON orders
  USING (company_id = ctx_company() AND ctx_role() = 'company_admin');
CREATE POLICY orders_driver_read ON orders FOR SELECT
  USING (company_id = ctx_company() AND driver_id = ctx_user());
CREATE POLICY orders_driver_edit ON orders FOR UPDATE
  USING (company_id = ctx_company() AND driver_id = ctx_user());

-- L'historique suit la visibilité de la commande.
CREATE POLICY history_read ON order_status_history FOR SELECT
  USING (EXISTS (SELECT 1 FROM orders o WHERE o.id = order_id));

-- ---------- Plans de départ (tarifs indicatifs, modifiables) ----------
INSERT INTO plans (code, name, price_monthly, max_drivers, max_orders_per_month) VALUES
  ('starter',    'Starter',    19,  3,    200),
  ('pro',        'Pro',        49,  15,   2000),
  ('entreprise', 'Entreprise', 149, NULL, NULL);

