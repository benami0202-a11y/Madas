import { adminClient, uploadCatalogImages } from "./lib";

const n = await uploadCatalogImages(adminClient());
console.log(`הועלו ${n} תמונות קטלוג`);
