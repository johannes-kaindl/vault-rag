/** Die Mitglieder des echten Plugins, die `reindexVault` und der Abbruch seit der Lauf-Sperre benutzen. Für Tests, die die Methoden aus dem Prototyp auf einer Attrappe rufen. */
import VaultRagPlugin from "../src/main";
import { createRunSlot } from "../src/vendor/kit/run-slot";

export function neuaufbauMitglieder(): Record<string, unknown> {
  const proto = VaultRagPlugin.prototype as unknown as Record<string, unknown>;
  return {
    reindexSlot: createRunSlot(),
    reindexRun: null,
    lastReindex: "never",
    healSlot: createRunSlot(),
    embeddingModelInUse: "testmodell",
    reindexPlan: proto.reindexPlan,
    startReindex: proto.startReindex,
    runReindex: proto.runReindex,
    stopIndexRuns: proto.stopIndexRuns,
    blockedMessage: proto.blockedMessage,
    queueFailedNotes: proto.queueFailedNotes,
    reseedFromSearchIndex: proto.reseedFromSearchIndex,
    heldOffer: null,
    heldOfferCount: 0,
    heldWindowOpen: false,
    adoptRunStamps: proto.adoptRunStamps,
    containerMark: proto.containerMark,
    holdForOffer: proto.holdForOffer,
    expireHeldOffer: proto.expireHeldOffer,
    showHeldOffer: proto.showHeldOffer,
    askHeldOffer: proto.askHeldOffer,
    answerHeldOffer: proto.answerHeldOffer,
    heldWriteRefusal: proto.heldWriteRefusal,
    writeHeldRebuild: proto.writeHeldRebuild,
  };
}
