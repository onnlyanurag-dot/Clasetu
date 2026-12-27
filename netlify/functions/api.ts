import serverless from "serverless-http";
import { createExpressApp } from "../../server";

let cachedHandler: any = null;

export const handler = async (event: any, context: any) => {
  try {
    if (!cachedHandler) {
      const app = await createExpressApp();
      cachedHandler = serverless(app);
    }
    return await cachedHandler(event, context);
  } catch (err: any) {
    console.error("[netlify/functions/api] Unhandled error:", {
      path: event?.path,
      httpMethod: event?.httpMethod,
      code: err?.code,
      message: err?.message || String(err),
    });
    return {
      statusCode: 500,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
      body: JSON.stringify({
        error: "API handler failed to process the request.",
        code: "API_HANDLER_ERROR",
      }),
    };
  }
};
