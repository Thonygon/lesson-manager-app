import { holidayPage } from '../server/holiday-page';

export function GET(request: Request) {
  return holidayPage(request, 'valentines-day');
}
