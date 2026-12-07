import type { SeverityLevel } from '../design/tokens';

/**
 * Realistic Dhaka demo/fallback data used when the backend API or Supabase
 * is not connected in local preview mode. Clearly labelled as DEMO_MOCK_DATA.
 */
export interface MockRescueCase {
  id: string;
  title: string;
  titleBn: string;
  species: 'dog' | 'cat' | 'bird';
  condition: 'injured' | 'sick' | 'abandoned' | 'needs_assistance';
  severity: SeverityLevel;
  location: string;
  locationBn: string;
  distanceKm: number;
  etaMinutes: number;
  waitingMinutes: number;
  timeAgo: string;
  timeAgoBn: string;
  priorityScore: number;
  aiConfidence: number;
  imageUrl: string;
  status: 'Pending' | 'Accepted' | 'In Progress' | 'Rescued';
  coarseLat: number;
  coarseLng: number;
}

export const DEMO_MOCK_STATS = {
  reported: 2840,
  rescued: 2311,
  volunteers: 412,
  medianMinutes: 11,
} as const;

export const DEMO_MOCK_CASES: MockRescueCase[] = [
  {
    id: 'demo-case-1',
    title: 'Injured dog, hind leg',
    titleBn: 'আহত কুকুর, পেছনের পা',
    species: 'dog',
    condition: 'injured',
    severity: 'critical',
    location: 'Dhanmondi 27 · area ~400 m',
    locationBn: 'ধানমন্ডি ২৭ · এলাকা ~৪০০ মি.',
    distanceKm: 0.8,
    etaMinutes: 8,
    waitingMinutes: 14,
    timeAgo: '14 min ago',
    timeAgoBn: '১৪ মি. আগে',
    priorityScore: 0.91,
    aiConfidence: 0.87,
    imageUrl: '/images/street-dog-dhaka.jpg',
    status: 'Pending',
    coarseLat: 23.751,
    coarseLng: 90.376,
  },
  {
    id: 'demo-case-2',
    title: 'Kitten under a parked car',
    titleBn: 'গাড়ির নিচে আটকা বিড়ালছানা',
    species: 'cat',
    condition: 'needs_assistance',
    severity: 'high',
    location: 'Mirpur 10 · area ~350 m',
    locationBn: 'মিরপুর ১০ · এলাকা ~৩৫০ মি.',
    distanceKm: 1.6,
    etaMinutes: 12,
    waitingMinutes: 32,
    timeAgo: '32 min ago',
    timeAgoBn: '৩২ মি. আগে',
    priorityScore: 0.78,
    aiConfidence: 0.74,
    imageUrl: '/images/kitten-dhaka.jpg',
    status: 'Pending',
    coarseLat: 23.807,
    coarseLng: 90.369,
  },
  {
    id: 'demo-case-3',
    title: 'Sick stray dog near market',
    titleBn: 'বাজারের পাশে অসুস্থ কুকুর',
    species: 'dog',
    condition: 'sick',
    severity: 'moderate',
    location: 'Gulshan 2 · area ~450 m',
    locationBn: 'গুলশান ২ · এলাকা ~৪৫০ মি.',
    distanceKm: 2.4,
    etaMinutes: 16,
    waitingMinutes: 60,
    timeAgo: '1 h ago',
    timeAgoBn: '১ ঘণ্টা আগে',
    priorityScore: 0.64,
    aiConfidence: 0.69,
    imageUrl: '/images/street-dog-dhaka.jpg',
    status: 'Accepted',
    coarseLat: 23.794,
    coarseLng: 90.414,
  },
];
