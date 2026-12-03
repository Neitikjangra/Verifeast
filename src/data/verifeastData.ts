export const VERIFEAST_LOGO_URL =
  '/assets/aistudio/VeriFeast_Saffron_7cb680c2.png';

export const HERO_IMAGE =
  '/src/assets/images/luxury_kashmiri_saffron_1796128685063.jpg';
export const PASSPORT_SCAN_IMAGE =
  '/src/assets/images/passport_jar_scan_1796122569906.jpg';

export const CATEGORY_IMAGES = {
  Spices: '/src/assets/images/studio_turmeric_powder_1796227391083.jpg',
  'Cold-Pressed Oils':
    '/src/assets/images/studio_mustard_oil_1796227392772.jpg',
  'Dairy & Pantry':
    '/src/assets/images/luxury_jaggery_ragi_jar_1796128686055.jpg',
} as const;

export const INDIA_PINCODE_HUBS: Record<string, string> = {
  '110001': 'Connaught Place, New Delhi',
  '110016': 'Hauz Khas, New Delhi',
  '400001': 'Fort & South Mumbai',
  '400050': 'Bandra West, Mumbai',
  '411001': 'Camp & Koregaon Park, Pune',
  '500033': 'Jubilee Hills, Hyderabad',
  '560001': 'MG Road, Bengaluru',
  '560034': 'Koramangala, Bengaluru',
  '560038': 'Indiranagar, Bengaluru',
  '600004': 'Mylapore, Chennai',
  '700019': 'Ballygunge, Kolkata',
};

// Catalogue, lab reports, fail-wall entries and recalls are served exclusively from the
// production database (Supabase) via /api/bootstrap. No product data is hard-coded here.
