-- Data clean-up only; no code reads wardens any more.

-- The warden is not a user of the dashboard. Switch off any warden sign-ins (as 014 did for Fellows).
-- The 'warden' role row stays so older audit rows still make sense; nobody can sign in with it.
UPDATE roster_entries SET active = FALSE WHERE role_id = (SELECT id FROM roles WHERE code = 'warden');
DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role_id = (SELECT id FROM roles WHERE code = 'warden'));
