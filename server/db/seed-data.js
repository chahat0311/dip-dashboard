// FILE: server/db/seed-data.js  (test data definition)
// Used by: scripts/seed.js (writes it to the database) and test/seed-data.test.js (checks it).

// Test data for local work and the staging database. Pure data, no DB access,
// so the unit test can check it without Postgres.
// Emails use the reserved .test domain so no real person is ever emailed.

export const THEMES = ['Heritage', 'Ecology', 'Livelihoods', 'Education', 'Health', 'Culture'];

const PLACES = [
  ['Rajasthan', 'Jaipur'], ['Kerala', 'Kochi'], ['Assam', 'Guwahati'], ['Gujarat', 'Ahmedabad'],
  ['Odisha', 'Bhubaneswar'], ['Punjab', 'Amritsar'], ['Tamil Nadu', 'Madurai'], ['Meghalaya', 'Shillong'],
  ['Madhya Pradesh', 'Bhopal'], ['Karnataka', 'Mysuru'], ['West Bengal', 'Kolkata'], ['Uttarakhand', 'Dehradun'],
  ['Himachal Pradesh', 'Shimla'], ['Bihar', 'Patna'], ['Goa', 'Panaji'], ['Telangana', 'Hyderabad'],
  ['Uttar Pradesh', 'Varanasi'], ['Andhra Pradesh', 'Visakhapatnam'], ['Sikkim', 'Gangtok'], ['Jammu and Kashmir', 'Srinagar'],
  ['Chhattisgarh', 'Raipur'], ['Jharkhand', 'Ranchi'], ['Nagaland', 'Kohima'], ['Puducherry', 'Puducherry'],
];

// Project title for each group, in the same order as PLACES (theme cycles Heritage, Ecology, Livelihoods, ...).
const TITLES = [
  'Walls That Remember: Stepwells and Water Heritage of Jaipur',
  'Backwater Lives: Mangroves, Fishing and Climate in Kochi',
  'Threads of the Brahmaputra: Muga Silk Weavers of Guwahati',
  "Pol to Classroom: Schooling in Ahmedabad's Old City",
  'Temple Town, Public Health: Community Clinics of Bhubaneswar',
  'Langar and Belonging: Community Kitchens of Amritsar',
  'Jasmine and Gopurams: Living Heritage around the Meenakshi Temple',
  'Living Root Bridges: Khasi Knowledge and Conservation',
  'After the Gas: Livelihoods and Memory in Old Bhopal',
  'Palace City Pathshalas: Sanskrit Schools of Mysuru',
  'Pharmacies of the Para: Neighbourhood Healthcare in North Kolkata',
  'Doon Valley Voices: Garhwali Folk Music in a Changing Town',
  'Summer Capital Stories: Colonial Architecture of Shimla',
  "Ganga's Edge: River Ecology and the Ghats of Patna",
  'Feni, Fish and Tourism: Changing Livelihoods in Goa',
  'Code and Kitab: Coaching Centres of Hyderabad',
  'Ghats and Healing: Ritual Care and Ayurveda in Varanasi',
  'Coastal Rhythms: Fisherfolk Festivals of Visakhapatnam',
  'Monasteries on the Ridge: Buddhist Heritage of Gangtok',
  'Floating Gardens: The Ecology of Dal Lake',
  'Bell Metal and Beyond: Dhokra Artisans of Chhattisgarh',
  'Learning in Many Tongues: Tribal Language Schools of Ranchi',
  'Hills and Healers: Traditional Medicine in Naga Villages',
  'Between Two Worlds: Franco-Tamil Culture in Puducherry',
];

// Made-up student names for the group member lists.
const FIRST = ['Aarav', 'Diya', 'Kabir', 'Ananya', 'Rohan', 'Ishita', 'Vivaan', 'Meera', 'Arjun', 'Saanvi', 'Dev', 'Tara',
  'Neel', 'Riya', 'Aditya', 'Kiara', 'Yash', 'Nisha', 'Zoya', 'Kunal', 'Pooja', 'Samar', 'Aisha'];
const LAST = ['Sharma', 'Iyer', 'Das', 'Patel', 'Mehta', 'Nair', 'Singh', 'Rao', 'Bose', 'Kapoor', 'Menon', 'Gill', 'Joshi'];
export const MEMBERS_PER_GROUP = 5;

export const GROUP_COUNT = 24;
const COMMITTEE_COUNT = 4;
// Campus housing blocks, for the head's view of who is leaving from where.
export const BLOCKS = ['Block A', 'Block B', 'Block C', 'Block D', 'Block E', 'Block F'];

const pad = (n) => String(n).padStart(2, '0');

// Build every seed list from the constants above. Group codes are G01..G24.
export function buildSeed(year = 2027) {
  const groups = PLACES.slice(0, GROUP_COUNT).map(([state, city], i) => ({
    code: `G${pad(i + 1)}`,
    title: TITLES[i],
    year,
    theme: THEMES[i % THEMES.length],
    primary_state: state,
    city,
  }));

  // Sign-in accounts: one head, 4 committee members, and one rep per group (added below).
  const users = [
    { email: 'head@dip.example.test', name: 'Head of DIP', role: 'head', group: null },
  ];
  for (let i = 1; i <= COMMITTEE_COUNT; i++) {
    users.push({ email: `committee${i}@dip.example.test`, name: `Committee Member ${i}`, role: 'committee', group: null });
  }
  // Each group has 5 students; the first one is the group's rep and can sign in.
  const members = groups.flatMap((g, i) => Array.from({ length: MEMBERS_PER_GROUP }, (_, k) => ({
    group: g.code,
    name: `${FIRST[(i * MEMBERS_PER_GROUP + k) % FIRST.length]} ${LAST[(i * 3 + k * 7) % LAST.length]}`,
    email: k === 0 ? `rep.${g.code.toLowerCase()}@dip.example.test` : `s${k}.${g.code.toLowerCase()}@dip.example.test`,
    is_rep: k === 0,
    housing_block: BLOCKS[(i * 2 + k * 5) % BLOCKS.length],
  })));
  for (const m of members.filter((x) => x.is_rep)) {
    users.push({ email: m.email, name: m.name, role: 'rep', group: m.group });
  }

  // Each committee member gets a block of 6 groups.
  const perPerson = GROUP_COUNT / COMMITTEE_COUNT;
  const assignments = [];
  groups.forEach((g, i) => {
    const n = Math.floor(i / perPerson) + 1;
    assignments.push({ group: g.code, email: `committee${n}@dip.example.test`, kind: 'committee' });
  });

  // Two sample itineraries so later stories (review queue, manifest) have data to show.
  const itineraries = [
    {
      group: 'G01', version: 1, status: 'Approved', auto_check_status: 'Passed', approver: 'committee1@dip.example.test',
      legs: [
        { from: ['Maharashtra', 'Pune', 'Pune Jn'], to: ['Rajasthan', 'Jaipur', 'Jaipur Jn'], mode: 'train', train_no: '12991',
          depart_at: `${year}-01-12T21:35:00+05:30`, arrive_at: `${year}-01-13T17:10:00+05:30` },
        { from: ['Rajasthan', 'Jaipur', 'Jaipur Jn'], to: ['Maharashtra', 'Pune', 'Pune Jn'], mode: 'train', train_no: '12992',
          depart_at: `${year}-01-24T14:50:00+05:30`, arrive_at: `${year}-01-25T10:30:00+05:30` },
      ],
    },
    {
      group: 'G02', version: 1, status: 'Pending review', auto_check_status: 'Running', approver: null,
      legs: [
        { from: ['Maharashtra', 'Pune', 'Pune Jn'], to: ['Kerala', 'Kochi', 'Ernakulam Jn'], mode: 'train', train_no: '16381',
          depart_at: `${year}-01-14T08:10:00+05:30`, arrive_at: `${year}-01-15T13:05:00+05:30` },
      ],
    },
  ];

  return { themes: THEMES, groups, users, members, assignments, itineraries };
}
