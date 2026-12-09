export const GOOGLE_CALENDAR_RECONNECT_REQUIRED = 'google_calendar_reconnect_required';

export class GoogleCalendarReconnectRequired extends Error {
  constructor() {
    super('Reconnect Google Calendar to resume syncing.');
    this.name = 'GoogleCalendarReconnectRequired';
  }
}
