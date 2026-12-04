import { onCall } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";
import { syncFamilyPeriod } from "./sync.js";
import { getCaller } from "./util.js";

// "public" lets the app reach these callables; each one checks the signed-in user itself.
setGlobalOptions({ region: "us-central1", maxInstances: 5, invoker: "public" });

export { createFamily, createParentInvite, joinFamily, createKid, setKidPin, removeKid, setKidGoogleEmail, claimKidAccount } from "./accounts.js";
export { askAboutChore, speakMessage } from "./ai.js";

/** Called by the app on open and by parents after editing chores. */
export const syncPeriod = onCall(async (req) => {
  const caller = await getCaller(req);
  return syncFamilyPeriod(caller.familyId);
});
