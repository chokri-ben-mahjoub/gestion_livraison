-- État courant d'un compte, relu à chaque requête authentifiée.
CREATE FUNCTION auth_get_user(p_id uuid)
RETURNS TABLE (id uuid, company_id uuid, role user_role, full_name text, email text,
               is_active boolean, company_status company_status)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.company_id, u.role, u.full_name, u.email, u.is_active, c.status
    FROM users u LEFT JOIN companies c ON c.id = u.company_id
   WHERE u.id = p_id
$$;
REVOKE EXECUTE ON FUNCTION auth_get_user(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_get_user(uuid) TO app_user;
