import "reflect-metadata";
import { Controller, Get, Module } from "@nestjs/common";
@Controller()
class HealthController {
  @Get("health")
  health() {
    return { status: "ok", service: "api", milestone: "M0" };
  }
}
@Module({ controllers: [HealthController] })
export class AppModule {}
