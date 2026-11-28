/** Fired when "Create agreement" is clicked in the sidebar while already on /agreements/new. */
export const CREATE_AGREEMENT_RESET_EVENT = "mx:create-agreement-reset";

export function requestCreateAgreementReset() {
  window.dispatchEvent(new Event(CREATE_AGREEMENT_RESET_EVENT));
}
