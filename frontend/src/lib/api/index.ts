import { affiliateApi } from "./affiliate";
import { materialFileUrl, materialThumbUrl, request } from "./client";
import { coreApi, type MaterialKind } from "./core";
import { threadsApi } from "./threads";

export const api = {
  ...coreApi,
  ...threadsApi,
  ...affiliateApi,
};

export { affiliateApi, coreApi, materialFileUrl, materialThumbUrl, request, threadsApi };
export type { MaterialKind };
