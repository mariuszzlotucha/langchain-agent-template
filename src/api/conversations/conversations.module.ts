import { Module } from "@nestjs/common";
import { ConversationsController } from "./conversations.controller.js";
import { ConversationsService } from "./conversations.service.js";

/** `ActiveRuns` comes from the global `CoreModule`. */
@Module({ controllers: [ConversationsController], providers: [ConversationsService] })
export class ConversationsModule {}
