import type { MvType, SystemId } from '../domain/types';

export interface SystemDef {
  id: SystemId;
  name: string;
  full: string;
  role: string;
  functions: string[];
  /** 이 시스템이 보통 원본을 갖는 데이터. 회사 아키텍처에 따라 달라질 수 있다. */
  owns: string[];
}

export interface SystemFlow {
  id: string;
  from: SystemId;
  to: SystemId;
  label: string;
  /** master: 기준정보·지시가 내려가는 흐름 / transaction: 실적이 올라오는 흐름 */
  kind: 'master' | 'transaction';
  desc: string;
}

export interface FlowStep {
  n: number;
  title: string;
  desc: string;
  systems: SystemId[];
  flows: string[];
  /** master: 기준정보를 참조해 계획·지시를 만드는 단계 / transaction: 실적이 발생해 재고·원가가 변하는 단계 */
  kind: 'master' | 'transaction';
  mv?: MvType[];
}

export const SYSTEMS: SystemDef[] = [
  {
    id: 'PLM',
    name: 'PLM',
    full: 'Product Lifecycle Management',
    role: '제품을 어떻게 설계했는지 관리한다.',
    functions: ['설계 품목 관리', 'E-BOM 관리', '설계 변경 관리', '도면 및 기술문서', 'E-BOM과 M-BOM 간 변환'],
    owns: ['설계 품목', 'E-BOM', '도면·기술문서', '설계 변경(ECO) 이력'],
  },
  {
    id: 'ERP',
    name: 'ERP',
    full: 'Enterprise Resource Planning',
    role: '무엇을 언제 얼마나 만들고 살지 계획하고, 재고와 원가를 결산한다.',
    functions: ['품목 기준정보', 'BOM 및 Routing', '생산계획', 'MRP', '구매 및 생산오더', '재고 및 제조원가', '회계 정산'],
    owns: ['품목 마스터', 'M-BOM·Routing', '구매·생산오더', '재고 장부', '제조원가'],
  },
  {
    id: 'MES',
    name: 'MES',
    full: 'Manufacturing Execution System',
    role: '생산오더를 현장에서 실행하고 실제로 일어난 일을 기록한다.',
    functions: ['생산오더 실행', '공정별 작업지시', '작업실적', '실제 자재 투입', '재공 관리', '품질 및 LOT 추적'],
    owns: ['공정별 작업지시', '공정 실적', '실제 자재 투입 이력', '재공 현황', 'LOT 계보'],
  },
  {
    id: 'POP',
    name: 'POP',
    full: 'Point of Production',
    role: '작업자가 현장 단말에서 지시를 확인하고 실적을 입력한다.',
    functions: ['작업자 작업지시 확인', '작업 시작 및 종료', '생산수량 등록', '불량수량 등록', '바코드 및 LOT 스캔'],
    owns: ['작업 시작·종료 시각', '작업자 입력 수량', '스캔 기록'],
  },
  {
    id: 'WMS',
    name: 'WMS',
    full: 'Warehouse Management System',
    role: '창고 안에서 물건이 어디에 있고 어떻게 움직이는지 관리한다.',
    functions: ['자재 및 제품 입고', '창고 및 로케이션 관리', '피킹', '자재불출', '재고이동', '제품 출하', 'LOT 및 Serial 관리'],
    owns: ['로케이션별 재고', '피킹·적치 작업', '입출고 실적'],
  },
  {
    id: 'QMS',
    name: 'QMS',
    full: 'Quality Management System',
    role: '검사 기준과 결과, 불량과 부적합 조치를 관리한다.',
    functions: ['수입검사', '공정검사', '최종검사', '불량 관리', '품질 이력', '부적합 LOT 추적'],
    owns: ['검사 기준', '검사 결과', '불량·부적합 이력'],
  },
];

export const FLOWS: SystemFlow[] = [
  {
    id: 'plm-erp-bom',
    from: 'PLM', to: 'ERP', label: 'E-BOM · 설계 품목', kind: 'master',
    desc: '설계가 확정한 품목과 E-BOM을 ERP로 넘긴다. ERP에서는 이를 바탕으로 제조 순서에 맞는 M-BOM을 구성한다.',
  },
  {
    id: 'plm-erp-eco',
    from: 'PLM', to: 'ERP', label: '설계 변경 (ECO)', kind: 'master',
    desc: '승인된 설계 변경과 적용 시작일을 ERP로 넘긴다. 새 리비전은 이후에 만드는 오더부터 적용된다.',
  },
  {
    id: 'erp-mes-order',
    from: 'ERP', to: 'MES', label: '생산오더', kind: 'transaction',
    desc: '확정된 생산오더를 현장으로 내려보낸다. 품목, 수량, 납기와 함께 오더에 복사된 BOM과 Routing이 전달된다.',
  },
  {
    id: 'erp-mes-master',
    from: 'ERP', to: 'MES', label: '품목 · BOM · Routing', kind: 'master',
    desc: '현장 실행에 필요한 품목, BOM, Routing, 작업장 기준정보를 MES에 동기화한다.',
  },
  {
    id: 'mes-pop-work',
    from: 'MES', to: 'POP', label: '공정별 작업지시', kind: 'master',
    desc: '생산오더를 공정 단위의 작업지시로 풀어 작업자 단말에 보여 준다.',
  },
  {
    id: 'pop-mes-result',
    from: 'POP', to: 'MES', label: '작업 시작·종료 · 수량 · LOT 스캔', kind: 'transaction',
    desc: '작업자가 입력한 시작·종료 시각, 양품·불량 수량, 스캔한 자재 LOT를 MES에 올린다.',
  },
  {
    id: 'mes-erp-result',
    from: 'MES', to: 'ERP', label: '생산실적 · 생산입고', kind: 'transaction',
    desc: '공정 실적과 완성 수량을 ERP에 보고한다. ERP는 이를 받아 재공원가를 올리고 생산입고를 처리한다.',
  },
  {
    id: 'mes-erp-consume',
    from: 'MES', to: 'ERP', label: '자재 투입 실적', kind: 'transaction',
    desc: '실제로 투입한 자재의 품목, 수량, LOT를 ERP에 보고한다. ERP 재고가 줄고 오더의 재료비가 늘어난다.',
  },
  {
    id: 'erp-wms-inbound',
    from: 'ERP', to: 'WMS', label: '입고 예정 (구매오더)', kind: 'master',
    desc: '구매오더의 입고 예정 정보를 창고에 알린다. 창고는 이를 기준으로 도착한 자재를 확인한다.',
  },
  {
    id: 'wms-erp-receipt',
    from: 'WMS', to: 'ERP', label: '입고 · 출하 실적', kind: 'transaction',
    desc: '창고에서 실제로 받은 수량과 내보낸 수량을 ERP에 보고한다. ERP의 재고 장부가 이 실적으로 갱신된다.',
  },
  {
    id: 'erp-wms-pick',
    from: 'ERP', to: 'WMS', label: '자재 예약 · 불출 지시', kind: 'master',
    desc: '생산오더에 예약된 자재 목록을 창고에 내려 피킹과 불출을 지시한다.',
  },
  {
    id: 'wms-mes-supply',
    from: 'WMS', to: 'MES', label: '자재 공급 (피킹 · 불출)', kind: 'transaction',
    desc: '피킹한 자재를 현장으로 넘긴다. 어떤 LOT를 얼마나 공급했는지가 함께 전달된다.',
  },
  {
    id: 'mes-qms-request',
    from: 'MES', to: 'QMS', label: '검사 요청', kind: 'transaction',
    desc: '검사 공정에 도달했거나 생산입고가 일어나면 해당 LOT의 검사를 요청한다.',
  },
  {
    id: 'qms-mes-result',
    from: 'QMS', to: 'MES', label: '검사 결과', kind: 'transaction',
    desc: '합격·불합격 판정을 MES에 돌려준다. 불합격이면 다음 공정으로 넘기지 않고 불량으로 처리한다.',
  },
  {
    id: 'qms-erp-status',
    from: 'QMS', to: 'ERP', label: '재고 상태 변경', kind: 'transaction',
    desc: '판정 결과에 따라 재고 상태를 검사대기에서 정상, 보류, 불량으로 바꾼다.',
  },
  {
    id: 'qms-wms-hold',
    from: 'QMS', to: 'WMS', label: 'LOT 보류 · 해제', kind: 'transaction',
    desc: '부적합 LOT를 창고에서 내보내지 못하게 막거나, 판정이 끝난 LOT의 보류를 푼다.',
  },
];

export const BUSINESS_FLOW: FlowStep[] = [
  {
    n: 1,
    title: '고객 주문 또는 생산계획 등록',
    desc: '무엇을 언제까지 몇 개 만들어야 하는지 수요를 등록한다. 재고는 아직 변하지 않는다.',
    systems: ['ERP'],
    flows: [],
    kind: 'master',
  },
  {
    n: 2,
    title: 'BOM 전개',
    desc: '수요 품목의 BOM을 아래로 펼쳐 필요한 반제품, 부품, 원자재를 찾는다. PLM에서 넘어온 설계 정보가 이 BOM의 바탕이다.',
    systems: ['PLM', 'ERP'],
    flows: ['plm-erp-bom', 'plm-erp-eco'],
    kind: 'master',
  },
  {
    n: 3,
    title: '자재소요량 계산',
    desc: '총소요량에서 재고와 입고 예정량을 빼 순소요량을 구하고, 리드타임을 역산해 구매·생산 계획오더를 만든다.',
    systems: ['ERP'],
    flows: [],
    kind: 'master',
  },
  {
    n: 4,
    title: '생산오더 생성',
    desc: '계획오더를 생산오더로 확정한다. 이 시점의 BOM과 Routing이 오더에 복사되어 현장으로 내려간다.',
    systems: ['ERP', 'MES'],
    flows: ['erp-mes-order', 'erp-mes-master'],
    kind: 'master',
    mv: ['ORDER'],
  },
  {
    n: 5,
    title: '자재 예약 및 할당',
    desc: '오더에 필요한 자재를 다른 용도로 쓰지 못하게 잡아 둔다. 현재고는 그대로이고 가용재고가 줄어든다.',
    systems: ['ERP', 'WMS'],
    flows: ['erp-wms-pick'],
    kind: 'master',
    mv: ['RESERVE'],
  },
  {
    n: 6,
    title: '자재 피킹',
    desc: '창고 로케이션에서 자재를 꺼내 불출 준비 장소로 모은다. 부족한 자재는 구매입고를 기다린다.',
    systems: ['WMS', 'ERP'],
    flows: ['erp-wms-inbound', 'wms-erp-receipt'],
    kind: 'transaction',
    mv: ['PO_RECEIPT', 'PICK'],
  },
  {
    n: 7,
    title: '자재불출 및 생산 투입',
    desc: '자재를 창고에서 현장으로 내보내 생산에 투입한다. 창고 재고가 줄고 그 금액이 재공원가로 옮겨 간다.',
    systems: ['WMS', 'MES', 'ERP'],
    flows: ['wms-mes-supply', 'mes-erp-consume'],
    kind: 'transaction',
    mv: ['ISSUE', 'BACKFLUSH', 'SUBCON_ISSUE'],
  },
  {
    n: 8,
    title: '공정별 생산실적 등록',
    desc: '작업자가 공정마다 양품 수량, 불량 수량, 작업시간을 입력한다. 작업시간만큼 노무비와 제조간접비가 오더에 쌓인다.',
    systems: ['POP', 'MES', 'ERP'],
    flows: ['mes-pop-work', 'pop-mes-result', 'mes-erp-result'],
    kind: 'transaction',
    mv: ['OP_CONFIRM', 'SCRAP'],
  },
  {
    n: 9,
    title: '재공 발생 및 공정 이동',
    desc: '공정을 마친 물량이 다음 공정으로 넘어간다. 아직 입고 전이므로 창고 재고가 아니라 오더의 재공으로 남아 있다.',
    systems: ['MES', 'POP'],
    flows: ['pop-mes-result'],
    kind: 'transaction',
    mv: ['OP_CONFIRM'],
  },
  {
    n: 10,
    title: '반제품 또는 완제품 생산입고',
    desc: '완성품을 창고 재고로 올린다. 재공원가가 제품 재고 금액으로 바뀌고 생산 LOT가 만들어진다.',
    systems: ['MES', 'ERP', 'WMS'],
    flows: ['mes-erp-result', 'wms-erp-receipt'],
    kind: 'transaction',
    mv: ['RECEIPT', 'SUBCON_RECEIPT'],
  },
  {
    n: 11,
    title: '품질검사 및 재고 상태 변경',
    desc: '검사 결과에 따라 재고 상태를 정상, 보류, 불량으로 바꾼다. 정상 판정을 받은 재고만 출하하거나 다음 생산에 쓸 수 있다.',
    systems: ['QMS', 'MES', 'ERP', 'WMS'],
    flows: ['mes-qms-request', 'qms-mes-result', 'qms-erp-status', 'qms-wms-hold'],
    kind: 'transaction',
    mv: ['QC'],
  },
  {
    n: 12,
    title: '생산오더 마감',
    desc: '남은 자재를 반납하고 오더를 닫는다. 닫힌 오더에는 더 이상 실적을 등록할 수 없다.',
    systems: ['MES', 'ERP'],
    flows: ['mes-erp-consume', 'mes-erp-result'],
    kind: 'transaction',
    mv: ['RETURN', 'ADJUST'],
  },
  {
    n: 13,
    title: '제조원가 정산',
    desc: '오더에 모인 실제 원가와 입고 금액의 차이를 계산해 원가 차이로 처리한다. 끝나지 않은 오더는 기말 재공으로 평가한다.',
    systems: ['ERP'],
    flows: [],
    kind: 'transaction',
    mv: ['SETTLE'],
  },
];
