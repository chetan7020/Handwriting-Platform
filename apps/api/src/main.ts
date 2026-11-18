import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.js";
import { BackendModule, PrivateErrorFilter } from "./backend.js";

const backendEnabled = process.env.HANDWRITING_M4 === "1";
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
app.enableShutdownHooks();
await app.listen(Number(process.env.PORT ?? 3000), "127.0.0.1");
