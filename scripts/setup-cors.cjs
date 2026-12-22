const {
  S3Client,
  PutBucketCorsCommand,
  GetBucketCorsCommand,
} = require("@aws-sdk/client-s3");

async function main() {
  const endpoint =
    process.env.STORAGE_ENDPOINT ||
    process.env.R2_ENDPOINT ||
    (process.env.R2_ACCOUNT_ID
      ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
      : undefined);

  const accessKeyId =
    process.env.R2_ACCESS_KEY_ID || process.env.STORAGE_ACCESS_KEY_ID;
  const secretAccessKey =
    process.env.R2_SECRET_ACCESS_KEY || process.env.STORAGE_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET || process.env.STORAGE_BUCKET;
  const region = process.env.STORAGE_REGION || process.env.R2_REGION || "auto";

  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) {
    console.error(
      "Missing storage environment variables. Ensure STORAGE_ENDPOINT, STORAGE_ACCESS_KEY_ID, STORAGE_SECRET_ACCESS_KEY, and STORAGE_BUCKET are set."
    );
    process.exit(1);
  }

  const client = new S3Client({
    region,
    endpoint,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });

  console.log(`Configuring CORS for bucket: "${bucket}" at ${endpoint}...`);

  try {
    await client.send(
      new PutBucketCorsCommand({
        Bucket: bucket,
        CORSConfiguration: {
          CORSRules: [
            {
              AllowedHeaders: ["*"],
              AllowedMethods: ["HEAD", "POST", "GET", "PUT"],
              AllowedOrigins: ["*"],
              ExposeHeaders: ["ETag"],
              MaxAgeSeconds: 3600,
            },
          ],
        },
      })
    );

    console.log("Successfully applied CORS rules to bucket!");

    const cors = await client.send(
      new GetBucketCorsCommand({ Bucket: bucket })
    );
    console.log("Current Bucket CORS Configuration:");
    console.log(JSON.stringify(cors.CORSRules, null, 2));
  } catch (error) {
    console.error("Failed to configure bucket CORS:", error);
    process.exit(1);
  }
}

main();
