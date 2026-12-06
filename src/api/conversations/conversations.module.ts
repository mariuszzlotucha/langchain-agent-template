import { Module } from "@nestjs/common";
import { ApprovalsService } from "./approvals.service.js";
import { ConversationsController } from "./conversations.controller.js";
import { ConversationsService } from "./conversations.service.js";

/** `ActiveRuns` comes from the global `CoreModule`. */
@Module({
  controllers: [ConversationsController],
  providers: [ConversationsService, ApprovalsService],
})
export class ConversationsModule {}
