import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, ServiceUnavailableException, UseGuards, ValidationPipe } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { ConfigService } from "@nestjs/config";
import { IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ArrayMaxSize, ArrayMinSize, Matches } from "class-validator";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { MessagingService } from "./messaging.service";

class CreateConversationDto {
  @IsIn(["direct","group"]) kind!:"direct"|"group";
  @IsOptional() @IsString() @MaxLength(120) title?:string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(99) @IsString({each:true}) @MinLength(3,{each:true}) @MaxLength(30,{each:true}) @Matches(/^[A-Za-z0-9_]{3,30}$/,{each:true}) usernames!:string[];
}
class SendMessageDto {
  @IsUUID() clientMessageId!:string;
  @IsString() @MinLength(1) @MaxLength(5000) text!:string;
}
@ApiTags("Messaging") @ApiBearerAuth() @UseGuards(AccessTokenGuard) @Controller()
export class MessagingController {
  constructor(private readonly service:MessagingService, private readonly config:ConfigService){}
  private assertEnabled(){
    if(this.config.get<string>("MESSAGING_API_ENABLED","false")!=="true") throw new ServiceUnavailableException({code:"MESSAGING_API_DISABLED"});
  }
  private user(req:AuthenticatedRequest){return req.auth!.userId;}
  @Post("conversations") create(@Req() req:AuthenticatedRequest,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:CreateConversationDto){this.assertEnabled();if(body.kind==="group"&&this.config.get<string>("GROUP_CONVERSATIONS_ENABLED","false")!=="true")throw new ServiceUnavailableException({code:"GROUP_CONVERSATIONS_DISABLED"});return this.service.createConversation(this.user(req),body);}
  @Get("conversations") list(@Req() req:AuthenticatedRequest){this.assertEnabled();return this.service.listConversations(this.user(req));}
  @Get("conversations/:id/messages")
  messages(@Req() req:AuthenticatedRequest,@Param("id", new ParseUUIDPipe()) id:string,@Query("before") before?:string,@Query("limit") limit?:string){
    this.assertEnabled();
    if(before && Number.isNaN(Date.parse(before))) throw new BadRequestException({code:"INVALID_MESSAGE_CURSOR"});
    const parsedLimit=limit===undefined?50:Number(limit);
    if(!Number.isInteger(parsedLimit)||parsedLimit<1||parsedLimit>100) throw new BadRequestException({code:"INVALID_MESSAGE_LIMIT"});
    return this.service.listMessages(this.user(req),id,before,parsedLimit);
  }
  @Post("conversations/:id/messages") @Throttle({default:{limit:30,ttl:60_000}}) send(@Req() req:AuthenticatedRequest,@Param("id", new ParseUUIDPipe()) id:string,@Body(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true})) body:SendMessageDto){this.assertEnabled();return this.service.sendMessage(this.user(req),id,body);}
}
