/**
 * Single source for the Level 1 verification wording (AC-WEB-21). The landing page, the create-agreement review step
 * and the milestone card all import these constants (WEB-T78); a unit test greps the UI sources for forbidden claims.
 */
export const LEVEL1_EXPLANATION =
  "The approver you name decides whether a milestone is accepted. MilestoneX records who approved what and when; it does not check that the work is genuine. If the approver is silent, approval happens automatically after the review window; if you disagree, you can open a dispute.";

export const LEVEL1_HEADLINE = "Authorized approval, not an oracle";

export const APPROVER_IS_FUNDER_WARNING =
  "You are the approver. You alone decide whether each milestone is accepted, and the recipient can only dispute a rejection. Name a separate approver if both sides should trust the review.";

export const APPROVER_OTHER_NOTE =
  "The approver can accept or reject each submission within the review window. Silence past the window counts as approval.";

export const TEST_NETWORK_NOTICE = "Test network only. No real funds are involved.";

export const PAUSED_BANNER =
  "Protocol paused. Actions are disabled, but withdrawals still work. A pause lifts automatically after at most 7 days.";

/** Words that would imply automatic or oracle-based verification of delivery. Used by the copy guard test (WEB-T79). */
export const FORBIDDEN_CLAIMS = [/automatically verif/i, /oracle[- ]verified/i, /verified delivery/i, /guarantees? (the )?work/i, /legally binding/i];
