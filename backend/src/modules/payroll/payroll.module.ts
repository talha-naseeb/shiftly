import { Module } from '@nestjs/common';
import { PayrollService } from './payroll.service';
import { PayrollRunService } from './payroll-run.service';
import { PayslipService } from './payslip.service';
import { PayrollWpsService } from './payroll-wps.service';
import { PayrollEosbService } from './payroll-eosb.service';
import { PayrollAnomalyService } from './payroll-anomaly.service';
import { PayrollController } from './payroll.controller';

@Module({
  controllers: [PayrollController],
  providers: [
    PayrollService,
    PayrollRunService,
    PayslipService,
    PayrollWpsService,
    PayrollEosbService,
    PayrollAnomalyService,
  ],
  exports: [PayrollService],
})
export class PayrollModule {}
