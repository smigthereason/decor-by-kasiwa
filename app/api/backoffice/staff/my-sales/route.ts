import {NextResponse} from 'next/server';
import {getApiStaff} from '@/lib/auth/api-authorization';
import {dbk62GetProductionSql} from '@/lib/db/dbk62-pos-cutover';

export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
// Self only, server-resolved immutable seller ID. No client-supplied staff ID.
export async function GET(request:Request){
  const staff=await getApiStaff(['STORE_STAFF','MANAGER','STORE','ADMIN','PRODUCTION_STAFF','PACKAGING_STAFF','DELIVERY_STAFF']);
  if(!staff.ok)return NextResponse.json({message:'Access denied.'},{status:staff.status,headers});
  const params=new URL(request.url).searchParams;
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit'}).formatToParts(new Date());
  const currentMonth=`${parts.find(p=>p.type==='year')?.value}-${parts.find(p=>p.type==='month')?.value}`;
  const month=params.get('month')??currentMonth;
  if(params.getAll('month').length>1||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<'2000-01'||month>currentMonth){
    return NextResponse.json({message:'Choose a valid current or previous sales month.'},{status:400,headers});
  }
  try{
    const sql=dbk62GetProductionSql();
    // Order cohorts use Nairobi calendar dates. Merchandise revenue excludes
    // delivery and recorded refunds, and only counts fully paid orders.
    const [row]=await sql`WITH bounds AS (SELECT
      date_trunc('day',now() AT TIME ZONE 'Africa/Nairobi') AT TIME ZONE 'Africa/Nairobi' AS day_start,
      date_trunc('week',now() AT TIME ZONE 'Africa/Nairobi') AT TIME ZONE 'Africa/Nairobi' AS week_start,
      (${month+'-01'}::date::timestamp AT TIME ZONE 'Africa/Nairobi') AS month_start,
      ((${month+'-01'}::date + interval '1 month') AT TIME ZONE 'Africa/Nairobi') AS month_end),
      sales AS (
        SELECT o.created_at AS sold_at, greatest(0,o.total_minor-o.delivery_minor-coalesce((SELECT sum(r.refund_minor) FROM public.dbk63_pos_refunds r WHERE r.order_id=o.order_id),0)) AS net_minor
        FROM public.dbk56_pos_orders o JOIN public.dbk62_manual_sales s ON s.order_id=o.order_id
        WHERE o.seller_id=${staff.customerId} AND o.channel='POS' AND o.financial_status='PAID'
        UNION ALL
        SELECT o.created_at, greatest(0,o.amount_minor-coalesce((o.snapshot->>'deliveryMinor')::bigint,0)-coalesce((SELECT sum(r.refund_minor) FROM public.dbk63_pos_refunds r WHERE r.order_id=o.order_id),0))
        FROM public.dbk68_daraja_orders o WHERE o.snapshot->>'sellerId'=${staff.customerId} AND o.payment_status='PAID'
        AND EXISTS(SELECT 1 FROM public.dbk55_paid_pos_settlements p WHERE p.order_id=o.order_id AND p.payment_provider='daraja'
          AND p.financial_status='PAID' AND p.provider_payment_id=o.checkout_id AND p.provider_receipt=o.receipt_number AND p.amount_minor=o.amount_minor AND p.currency='KES')
        AND NOT EXISTS(SELECT 1 FROM public.dbk62_manual_sales s WHERE s.order_id=o.order_id)
      ) SELECT coalesce(sum(net_minor) FILTER (WHERE sold_at>=day_start),0)::text AS today,
        coalesce(sum(net_minor) FILTER (WHERE sold_at>=week_start),0)::text AS week,
        coalesce(sum(net_minor) FILTER (WHERE sold_at>=month_start AND sold_at<month_end),0)::text AS month,
        count(*) FILTER (WHERE sold_at>=month_start AND sold_at<month_end AND net_minor>0)::integer AS month_sales
      FROM sales CROSS JOIN bounds WHERE (sold_at>=least(day_start,week_start) OR (sold_at>=month_start AND sold_at<month_end)) AND sold_at<=now()`;
    const amounts=[row?.today,row?.week,row?.month].map(Number);
    if(amounts.some(n=>!Number.isSafeInteger(n)||n<0))throw Error('INVALID_SALES_TOTAL');
    return NextResponse.json({today:amounts[0]/100,week:amounts[1]/100,month:amounts[2]/100,monthSales:Number(row?.month_sales||0),monthPeriod:month},{headers});
  }catch{ return NextResponse.json({message:'Your sales totals are temporarily unavailable.'},{status:503,headers}); }
}
