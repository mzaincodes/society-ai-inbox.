import { BadRequestException, Controller, Get, Param, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';

@Controller('records')
@UseGuards(AuthGuard)
export class RecordsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('summary')
  async summary() {
    const [bookings, payments, financeQueries, recovery, complaints, leads, transfers, possessions] = await Promise.all([
      this.prisma.booking.count(),
      this.prisma.paymentRecord.count(),
      this.prisma.financeQuery.count(),
      this.prisma.recoveryCase.count(),
      this.prisma.complaint.count(),
      this.prisma.lead.count(),
      this.prisma.transferRequest.count(),
      this.prisma.possessionRequest.count(),
    ]);
    return { Booking: bookings, PaymentRecord: payments, FinanceQuery: financeQueries, RecoveryCase: recovery, Complaint: complaints, Lead: leads, TransferRequest: transfers, PossessionRequest: possessions };
  }

  @Get(':type')
  async list(@Param('type') type: string) {
    const orderBy = { createdAt: 'desc' as const };
    switch (type) {
      case 'Booking':
        return this.prisma.booking.findMany({ orderBy, include: { dealer: { select: { name: true } } } });
      case 'PaymentRecord':
        return this.prisma.paymentRecord.findMany({ orderBy });
      case 'FinanceQuery':
        return this.prisma.financeQuery.findMany({ orderBy });
      case 'RecoveryCase':
        return this.prisma.recoveryCase.findMany({ orderBy, include: { promises: true } });
      case 'Complaint':
        return this.prisma.complaint.findMany({ orderBy });
      case 'Lead':
        return this.prisma.lead.findMany({ orderBy });
      case 'TransferRequest':
        return this.prisma.transferRequest.findMany({ orderBy });
      case 'PossessionRequest':
        return this.prisma.possessionRequest.findMany({ orderBy });
      default:
        throw new BadRequestException('Unknown record type');
    }
  }
}
