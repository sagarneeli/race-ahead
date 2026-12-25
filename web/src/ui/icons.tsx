const PATHS = {
  line: '<path d="M5 21c0-9 14-8 14-18" stroke-dasharray="3.4 4.4"/>',
  help: '<circle cx="12" cy="12" r="6"/><path d="M12 9v3.5M12 15v.01M4 6a10 10 0 0 0 0 12M20 6a10 10 0 0 1 0 12"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.5 4.5 0 0 1 0 6M18 6a9 9 0 0 1 0 12"/>',
  pause: '<path d="M8.5 5v14M15.5 5v14" stroke-width="3"/>',
  keys: '<rect x="9" y="4" width="6" height="6" rx="1"/><rect x="2" y="13" width="6" height="6" rx="1"/><rect x="9" y="13" width="6" height="6" rx="1"/><rect x="16" y="13" width="6" height="6" rx="1"/>',
  touch: '<path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/>',
  tilt: '<rect x="3" y="7" width="18" height="10" rx="2" transform="rotate(-18 12 12)"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5"/>',
  drift: '<path d="M7 20c-3-5 9-6 6-11-1-2-4-2-4-5M15 20c-2-4 6-6 4-11"/>',
  nitro: '<path d="M13 2L5 13.5h6L10 22l9-12.5h-6.5z"/>',
  brake: '<path d="M12 4v16M5 13l7 7 7-7"/>',
  steer: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.2"/><path d="M3.4 10.5l6.4.9M20.6 10.5l-6.4.9M12 14.2V21"/>',
  slow: '<path d="M4 17a8.5 8.5 0 1 1 16 0M12 15L7.5 10.5"/>',
  buzz: '<rect x="8" y="4" width="8" height="16" rx="2"/><path d="M4.5 9v6M19.5 9v6"/>',
  ghost: '<path d="M5 21V11a7 7 0 0 1 14 0v10l-2.4-2-2.3 2-2.3-2-2.3 2-2.3-2zM9.5 11v.01M14.5 11v.01"/>',
  sideways: '<rect x="3" y="7.5" width="18" height="9" rx="2"/><path d="M6 4.2A9 9 0 0 1 16 3M16 3l-2.6-1.6M16 3l-1.9 2.4"/>',
};
export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: PATHS[name] }} />;
