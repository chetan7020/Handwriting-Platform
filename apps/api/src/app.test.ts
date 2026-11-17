import { Test } from "@nestjs/testing";
import request from "supertest";
import { it, expect } from "vitest";
import { AppModule } from "./app.js";
it("M0 API serves health through the Nest HTTP stack", async () => {
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = module.createNestApplication();
  await app.init();
  try {
    const response = await request(app.getHttpServer())
      .get("/health")
      .expect(200);
    expect(response.body).toEqual({
      status: "ok",
      service: "api",
      milestone: "M0",
    });
    await request(app.getHttpServer()).get("/documents").expect(404);
  } finally {
    await app.close();
  }
});
