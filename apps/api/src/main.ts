import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { LocalAccess } from "./access.js";
import { AppModule } from "./app.js";
import { BackendModule, PrivateErrorFilter } from "./backend.js";

const backendEnabled = process.env.HANDWRITING_M4 === "1";
const access = backendEnabled
  ? new LocalAccess(process.env.HANDWRITING_LOCAL_TOKENS ?? "")
  : undefined;
@Module({
  imports: [
    AppModule,
    ...(backendEnabled ? [await BackendModule.connect()] : []),
  ],
})
class RootModule {}

const app = await NestFactory.create<NestExpressApplication>(RootModule, {
  bodyParser: false,
});
app.useGlobalFilters(new PrivateErrorFilter());
if (access) {
  app.use(access.middleware);
  app.useBodyParser("json", { limit: "1mb", inflate: false });
  app.useBodyParser("raw", {
    type: "text/plain",
    limit: "400kb",
    inflate: false,
  });
  app.useBodyParser("raw", {
    type: ["image/png", "image/jpeg"],
    limit: "20mb",
    inflate: false,
  });
}
const server = app.getHttpServer() as import("node:http").Server;
server.headersTimeout = 10_000;
server.requestTimeout = 35_000;
app.enableShutdownHooks();
await app.listen(Number(process.env.PORT ?? 3000), "127.0.0.1");
