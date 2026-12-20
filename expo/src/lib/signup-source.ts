import pages from './software-pages.json';

import channels from "./channels.json";
export { channels };
const entries = pages.flatMap(group => Object.values(group).map(row => row[0]));

export function signupSource(source = '', entry = '') {
  return {
    ...(channels.includes(source) && { discovery_source: source }),
    ...(entries.includes(entry) && { signup_page: entry }),
  };
}
