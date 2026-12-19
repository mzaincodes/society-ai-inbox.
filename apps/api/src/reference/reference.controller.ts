import { Controller, Get, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';
import { ToolsService } from '../tools/tools.service';
import { evaluateDues } from '../common/rules';

@Controller('reference')
@UseGuards(AuthGuard)
export class ReferenceController {
  constructor(private readonly prisma: PrismaService, private readonly tools: ToolsService) {}

  @Get('plots')
  async plots(@Query() q: { block?: string; status?: string; size?: string; q?: string }) {
    const rows = await this.prisma.plot.findMany({
      where: {
        ...(q.block ? { block: q.block } : {}),
        ...(q.status ? { status: q.status as any } : {}),
        ...(q.size ? { sizeMarla: parseInt(q.size, 10) } : {}),
        ...(q.q ? { id: { contains: q.q.toUpperCase() } } : {}),
      },
      orderBy: [{ block: 'asc' }, { number: 'asc' }],
      include: { ownerships: { where: { toDate: null }, include: { person: true } }, installments: true },
    });
    return rows.map((p) => {
      const dues = p.installments.length ? evaluateDues(p.installments) : null;
      return {
        id: p.id, block: p.block, number: p.number, sizeMarla: p.sizeMarla, category: p.category, status: p.status, price: p.price, street: p.street,
        owner: p.ownerships[0]?.person ? { name: p.ownerships[0].person.name, phone: p.ownerships[0].person.phone } : null,
        overdueCount: dues?.overdueCount ?? 0, overdueAmount: dues?.overdueAmount ?? 0, lateFeesOutstanding: dues?.lateFeesOutstanding ?? 0,
      };
    });
  }

  @Get('plots/:id')
  async plot(@Param('id') id: string) {
    const plot: any = await this.tools.getPlot(id);
    if (!plot.found) throw new NotFoundException(plot.error);
    const [dues, payments] = await Promise.all([this.tools.getDues(id), this.tools.getPayments(id, 20)]);
    return { ...plot, ledger: dues, payments };
  }

  @Get('people')
  async people(@Query('q') q?: string) {
    return this.prisma.person.findMany({
      where: q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }] } : {},
      include: { ownerships: { where: { toDate: null }, select: { plotId: true } } },
      orderBy: { name: 'asc' },
      take: 300,
    });
  }

  @Get('dealers')
  dealers() {
    return this.prisma.dealer.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { bookings: true } } } });
  }
}
