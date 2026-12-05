import { Body, Controller, Get, Param, Post, Query, Req, UseGuards, ValidationPipe } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ArrayMaxSize, ArrayMinSize, Matches } from "class-validator";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { MessagingService } from "./messaging.service";

class CreateConversationDto {
  @IsIn(["direct","group"]) kind!:"direct"|"group";
  @IsOptional() @IsString() @MaxLength(120) title?:string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(99) @IsString({each:true}) @MaxLength(32,{each:true}) @Matches(/^[a-zA-Z0-9_.-]+$/,{each:true}) usernames!:string[];
}
class SendMessageDto {
  @IsUUID() clientMessageId!:string;
  @IsString() @MinLength(1) @MaxLength(5000) text!:string;
}
@ApiTags("Messaging") @ApiBearerAuth() @UseGuards(AccessTokenGuard) @Controller()
export class MessagingController {
  constructor(private readonly service:MessagingService){}
  private user(req:AuthenticatedRequest){return req.auth!.userId;}
  @Post("conversations") create(@Req() req:AuthenticatedRequest,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:CreateConversationDto){return this.service.createConversation(this.user(req),body);}
  @Get("conversations") list(@Req() req:AuthenticatedRequest){return this.service.listConversations(this.user(req));}
  @Get("conversations/:id/messages") messages(@Req() req:AuthenticatedRequest,@Param("id") id:string,@Query("before") before?:string,@Query("limit") limit?:string){return this.service.listMessages(this.user(req),id,before,Number(limit)||50);}
  @Post("conversations/:id/messages") @Throttle({default:{limit:30,ttl:60_000}}) send(@Req() req:AuthenticatedRequest,@Param("id") id:string,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:SendMessageDto){return this.service.sendMessage(this.user(req),id,body);}
}
