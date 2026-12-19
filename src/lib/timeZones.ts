/**
 * The time zones a job can ask people to work in: the IANA name → what the website shows.
 * Two offsets: winter / summer time.
 */
export const TIME_ZONES = {
  'Pacific/Honolulu': 'Hawaii Time, UTC-10',
  'America/Anchorage': 'Alaska Time, UTC-9/-8',
  'America/Los_Angeles': 'US Pacific Time, UTC-8/-7',
  'America/Denver': 'US Mountain Time, UTC-7/-6',
  'America/Chicago': 'US Central Time, UTC-6/-5',
  'America/New_York': 'US Eastern Time, UTC-5/-4',
  'America/Halifax': 'Atlantic Time, UTC-4/-3',
  'America/Sao_Paulo': 'Brazil Time, UTC-3',
  UTC: 'UTC',
  'Europe/London': 'UK Time, UTC+0/+1',
  'Europe/Paris': 'Central European Time, UTC+1/+2',
  'Africa/Lagos': 'West Africa Time, UTC+1',
  'Europe/Athens': 'Eastern European Time, UTC+2/+3',
  'Africa/Cairo': 'Egypt Time, UTC+2/+3',
  'Africa/Johannesburg': 'South Africa Time, UTC+2',
  'Africa/Nairobi': 'East Africa Time, UTC+3',
  'Asia/Riyadh': 'Saudi Arabia Time, UTC+3',
  'Europe/Istanbul': 'Turkey Time, UTC+3',
  'Asia/Dubai': 'Gulf Time, UTC+4',
  'Asia/Karachi': 'Pakistan Time, UTC+5',
  'Asia/Kolkata': 'India Time, UTC+5:30',
  'Asia/Kathmandu': 'Nepal Time, UTC+5:45',
  'Asia/Dhaka': 'Bangladesh Time, UTC+6',
  'Asia/Bangkok': 'Indochina Time, UTC+7',
  'Asia/Shanghai': 'China Time, UTC+8',
  'Asia/Singapore': 'Singapore Time, UTC+8',
  'Asia/Manila': 'Philippines Time, UTC+8',
  'Asia/Tokyo': 'Japan Time, UTC+9',
  'Asia/Seoul': 'Korea Time, UTC+9',
  'Australia/Brisbane': 'Brisbane Time, UTC+10',
  'Australia/Sydney': 'Sydney Time, UTC+10/+11',
  'Pacific/Auckland': 'New Zealand Time, UTC+12/+13',
} as const;
export type TimeZone = keyof typeof TIME_ZONES;
export const TIME_ZONE_IDS = Object.keys(TIME_ZONES) as [TimeZone, ...TimeZone[]];

/** "Asia/Dhaka" → "Bangladesh Time, UTC+6" */
export const timeZoneLabel = (id: string): string => TIME_ZONES[id as TimeZone] ?? id;
