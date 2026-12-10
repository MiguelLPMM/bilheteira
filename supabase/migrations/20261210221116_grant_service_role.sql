-- The server's secret key (service_role) bypasses RLS but still needs table privileges,
-- which this project does not grant automatically. Give it full access to the public schema,
-- now and for tables created later. anon/authenticated stay explicitly granted per migration.

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
