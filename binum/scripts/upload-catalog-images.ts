import { adminClient, uploadCatalogImages } from "./lib";

uploadCatalogImages(adminClient()).then((n) => console.log(`הועלו ${n} תמונות קטלוג`));
