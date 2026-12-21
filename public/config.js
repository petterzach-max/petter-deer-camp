// Public app config. Safe to commit: no private data here.
// The Supabase anon key is designed to be public; Row Level Security protects the data.
window.CAMP_CONFIG = {
  campName: 'Petter Deer Camp',
  hunterGreeting: 'Dad',
  // Rough map center for the first frame only (county-level, not a stand location).
  regionCenter: [29.70, -96.78],
  timezone: 'America/Chicago',

  // Fill these in after creating the Supabase project (see db/README.md).
  supabaseUrl: '',
  supabaseAnonKey: '',
  campEmail: '', // the one shared camp account; the camp passcode is its password

  // Local development only: camp data file outside the deployed folder. Never deployed.
  devDataUrl: '../private/camp.geojson',
  devGridUrl: '../private/cost_grid.json',
};
