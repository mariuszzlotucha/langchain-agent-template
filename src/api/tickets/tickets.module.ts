import { Module } from "@nestjs/common";
import { TriageController } from "./triage.controller.js";
import { TriageService } from "./triage.service.js";

/** `ActiveRuns` and `CORE` come from the global `CoreModule`. */
@Module({ controllers: [TriageController], providers: [TriageService] })
export class TicketsModule {}
