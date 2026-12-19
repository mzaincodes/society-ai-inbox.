import { Body, CanActivate, Controller, createParamDecorator, ExecutionContext, Get, Injectable, Module, OnModuleInit, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { PrismaService } from '../prisma/prisma.service';
import { config } from '../config';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  title: string;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) throw new UnauthorizedException('Login required');
    let claims: AuthUser;
    try {
      claims = jwt.verify(token, config.jwtSecret) as AuthUser;
    } catch {
      throw new UnauthorizedException('Session expired — please log in again');
    }
    // the token must belong to a user that still exists (e.g. after the demo data is re-seeded)
    const user = await this.prisma.user.findUnique({ where: { id: claims.id }, select: { id: true } });
    if (!user) throw new UnauthorizedException('Session expired — please log in again');
    req.user = claims;
    return true;
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);

@Controller('auth')
export class AuthController implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  /** Every staff account uses STAFF_PASSWORD (public deploys), or the published demo123 when it isn't set. */
  async onModuleInit() {
    const pw = process.env.STAFF_PASSWORD || 'demo123';
    const users = await this.prisma.user.findMany({ select: { id: true, passwordHash: true } });
    const stale: string[] = [];
    for (const u of users) if (!(await bcrypt.compare(pw, u.passwordHash))) stale.push(u.id);
    if (stale.length) await this.prisma.user.updateMany({ where: { id: { in: stale } }, data: { passwordHash: await bcrypt.hash(pw, 10) } });
  }

  @Post('login')
  async login(@Body() body: { email?: string; password?: string }) {
    const user = body.email ? await this.prisma.user.findUnique({ where: { email: body.email.trim().toLowerCase() } }) : null;
    if (!user || !(await bcrypt.compare(body.password ?? '', user.passwordHash))) throw new UnauthorizedException('Invalid email or password');
    const payload: AuthUser = { id: user.id, name: user.name, email: user.email, title: user.title };
    return { token: jwt.sign(payload, config.jwtSecret, { expiresIn: '7d' }), user: payload };
  }

  @Get('me')
  @UseGuards(AuthGuard)
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  /** For the MCP page: signed-in staff can copy the token they need for the HTTP MCP endpoint. */
  @Get('mcp-token')
  @UseGuards(AuthGuard)
  mcpToken() {
    return { token: config.mcpToken || null };
  }

  @Get('demo-users')
  async demoUsers() {
    const users = await this.prisma.user.findMany({ select: { name: true, email: true, title: true }, orderBy: { createdAt: 'asc' } });
    // The shared password is only shown while it is the public demo default.
    return { users, password: process.env.STAFF_PASSWORD ? null : 'demo123' };
  }
}

@Module({ controllers: [AuthController], providers: [AuthGuard], exports: [AuthGuard] })
export class AuthModule {}
