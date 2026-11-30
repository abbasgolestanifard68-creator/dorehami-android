import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from "@nestjs/common";
import type { Response } from "express";
import type { RequestWithId } from "../http/request-id";

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<RequestWithId>();
    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const raw = exception instanceof HttpException ? exception.getResponse() : undefined;
    const body = typeof raw === "object" && raw !== null ? raw as Record<string, unknown> : {};
    const code = typeof body.code === "string" ? body.code :
      status === 400 ? "VALIDATION_ERROR" :
      status === 401 ? "UNAUTHORIZED" :
      status === 403 ? "FORBIDDEN" :
      status === 404 ? "NOT_FOUND" :
      status === 429 ? "RATE_LIMITED" :
      status >= 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR";
    const message = status >= 500 ? "درخواست در حال حاضر قابل انجام نیست." :
      typeof body.message === "string" ? body.message :
      Array.isArray(body.message) ? "اطلاعات ارسالی معتبر نیست." : "درخواست قابل پردازش نیست.";
    response.status(status).json({ error: { code, message, requestId: request.requestId ?? "unavailable" } });
  }
}
