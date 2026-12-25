export const SITE_URL = 'https://www.99care.org';

export interface ServiceLocation {
  name: string;
  selectValue: string;
  badge: string;
  highlights: string;
  description: string;
}

export const SERVICE_LOCATIONS: ServiceLocation[] = [
  {
    name: 'Surat',
    selectValue: 'Surat',
    badge: 'Head Office',
    highlights: 'Adajan, Pal, Vesu, Piplod, City Light, Athwa, Katargam, Varachha',
    description: '24/7 rapid nursing & caretaker dispatch across all Surat residential zones.',
  },
  {
    name: 'Vadodara (Baroda)',
    selectValue: 'Vadodara (Baroda)',
    badge: 'Active Hub',
    highlights: 'Alkapuri, Gotri, Akota, Manjalpur, Karelibaug, Vasna-Bhayli',
    description: 'Verified home nurses, elderly care, and maternity/japa support across Vadodara.',
  },
  {
    name: 'Anand',
    selectValue: 'Anand',
    badge: 'Active Hub',
    highlights: 'Vallabh Vidyanagar, Karamsad, Gamdi, Station Road, Bakrol',
    description: 'Trusted patient caretakers and post-hospital recovery care across Anand.',
  },
  {
    name: 'Vapi',
    selectValue: 'Vapi',
    badge: 'Active Hub',
    highlights: 'Chala, Gunjan, GIDC, Chanod, Imran Nagar, Daman Road',
    description: 'Dedicated bedside attendants, baby care, and home nursing across Vapi.',
  },
  {
    name: 'Valsad',
    selectValue: 'Valsad',
    badge: 'Active Hub',
    highlights: 'Tithal Road, Halar, Abrama, Station Road, Mograwadi',
    description: 'Compassionate home healthcare and senior care specialists serving Valsad.',
  },
];

export const SERVICE_CITY_SUMMARY = 'Surat, Vadodara (Baroda), Anand, Vapi & Valsad';

export const APPOINTMENT_CITY_OPTIONS = [
  'Surat',
  'Vadodara (Baroda)',
  'Anand',
  'Vapi',
  'Valsad',
  'Navsari',
  'Bardoli',
  'Bharuch',
  'Other',
];

export const SERVICE_AREA_SCHEMA = [
  { '@type': 'City', name: 'Surat' },
  { '@type': 'City', name: 'Vadodara' },
  { '@type': 'City', name: 'Anand' },
  { '@type': 'City', name: 'Vapi' },
  { '@type': 'City', name: 'Valsad' },
];
