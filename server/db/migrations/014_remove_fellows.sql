-- Data clean-up only; no code reads fellows any more.

-- Fellows are not users of the dashboard. Switch off any Fellow sign-ins and their group assignments.
-- (The 'fellow' role row stays so older audit rows still make sense; nobody can sign in with it.)
UPDATE roster_entries SET active = FALSE WHERE role_id = (SELECT id FROM roles WHERE code = 'fellow');
DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role_id = (SELECT id FROM roles WHERE code = 'fellow'));
DELETE FROM group_assignments WHERE kind = 'fellow';
