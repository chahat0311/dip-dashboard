-- Used by: components/c8-past-projects and scripts/seed-past-projects.js.

-- C8 Past Projects (US3): title, year, group, optional link to a site with more data.
-- Applied by `npm run migrate` (the runner wraps each file in a transaction).

CREATE TABLE past_projects (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title       text        NOT NULL CHECK (length(title) BETWEEN 3 AND 500),
  title_key   text        NOT NULL,                 -- lower-case letters/digits only; makes re-uploads update, not duplicate
  year_label  text        NOT NULL CHECK (year_label ~ '^\d{4}(-\d{2})?$'),   -- '2023-24' (or '2024')
  group_label text        CHECK (length(group_label) <= 60),                  -- 'Group 7'
  group_no    integer GENERATED ALWAYS AS (substring(group_label from '(\d{1,9})')::integer) STORED, -- numeric sort of groups
  link_url    text        CHECK (link_url IS NULL OR (link_url ~* '^https?://' AND length(link_url) <= 2048)),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX past_projects_year_title_uq ON past_projects (year_label, title_key);
CREATE INDEX past_projects_filter_idx ON past_projects (year_label DESC, group_label);

