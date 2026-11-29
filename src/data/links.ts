/**
 * Outside pages the app links to. A link left `null` hides its row, so a build
 * never ships a dead link: fill these in before handing a build to testers.
 */
export const LINKS: { feedback: string | null; privacy: string | null } = {
  /** Where testers send feedback: a form URL or a `mailto:` address. */
  feedback: null,
  /** The privacy policy (required for Health Connect). */
  privacy: null,
};
