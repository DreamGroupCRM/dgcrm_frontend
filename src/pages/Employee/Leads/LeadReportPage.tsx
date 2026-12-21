import React from 'react';
import LeadReportView from '../../../components/leads/LeadReportView';
import { ROUTES } from '../../../constants';

// V_32.0 (client review) — Leads Report (a Head sees their team, others themselves).
const LeadReportPage: React.FC = () => <LeadReportView basePath={ROUTES.EMPLOYEE.LEADS} />;
export default LeadReportPage;
