/**
 * Empty stub for optional Capacitor deps in UI web build.
 * Real Capacitor native build will provide actual plugins.
 * UI factory uses dynamic import with try/catch, so this stub is never critical path.
 */
export const Preferences = {
  get: async () => ({ value: null }),
  set: async () => {},
  remove: async () => {},
}
export const Filesystem = {}
export default { Preferences, Filesystem }
