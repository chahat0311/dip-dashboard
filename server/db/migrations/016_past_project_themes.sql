-- Used by: c8-past-projects (theme filter/sort). The theme is computed by PostgreSQL from the title.

-- A theme for each past project, worked out from words in its title, so the list can be filtered and sorted by theme.
ALTER TABLE past_projects ADD COLUMN IF NOT EXISTS theme TEXT GENERATED ALWAYS AS (CASE
  WHEN title ~* '(wildlife|tiger|forest|jungle|grove|sundarban|eucalyptus|island|waters|ecolog|conservation|waste|\mriver|\mlake)'
    THEN 'Ecology & Environment'
  WHEN title ~* '(culinar|cuisine|chocolate|coffee|dhaba|spice|flavour|bhojon|dawat|\mcafe)' THEN 'Food & Cuisine'
  WHEN title ~* '(kabaddi|cricket|\mgoal|gatka|urumi|freediv|\msports?\M)' THEN 'Sport'
  WHEN title ~* '(craft|weav|loom|carpet|textile|bandhani|ikat|chikankari|kundan|gehena|mojari|pearl|coir|industry|ghungroo|kaarigar|fibre|handmade)'
    THEN 'Crafts & Industry'
  WHEN title ~* '(music|mando|melod|qawwali|kathakali|hip-? ?hop|\mrap\M|cinema|content creation|\mart\M|\mstars?\M|kavad|kāvad|\mdanc|\mstage)'
    THEN 'Music, Art & Performance'
  WHEN title ~* '(heritage|temple|\mforts?\M|empire|architecture|stepwell|history|ithihaas|portuguese|maratha|nizam|ahilyabai|hampi|sacred|jewel)'
    THEN 'Heritage & History'
  WHEN title ~* '(market|bazaar|touris|entrepreneur|start-up|\mfarm|econom|occupation|labour|worker|stores|dukaan|wellness|smart|skill|cash)'
    THEN 'Livelihoods & Economy'
  WHEN title ~* '(women|tribe|communit|tibet|citizenship|exile|wedding|\marmy|educat|sevayat|social|festival|koli)'
    THEN 'Communities & Identity'
  ELSE 'Society & Culture' END) STORED;
CREATE INDEX IF NOT EXISTS past_projects_theme_idx ON past_projects (theme);
