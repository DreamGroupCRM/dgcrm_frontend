import React from 'react';
import LeadReportView from '../../../../components/leads/LeadReportView';
import { ROUTES } from '../../../../constants';

// V_32.0 (client review) — Leads Report (Admin).
const LeadReportPage: React.FC = () => <LeadReportView basePath={ROUTES.ADMIN.LEADS} />;
export default LeadReportPage;
