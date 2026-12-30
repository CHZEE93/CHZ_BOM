/**
 * 도메인 모델.
 *
 * 설계 원칙 (요구사항 15장):
 *  - 품목 유형(ItemType)과 조달 방식(Procurement)은 서로 독립인 속성이다. "구매품"은 유형이 아니라 조달 방식이다.
 *  - BOM(무엇을 얼마나)과 Routing(어떤 순서로)은 별도 기준정보다.
 *  - BOM/Routing 은 기준정보이고, 재고·재공·LOT·원가는 시뮬레이션(실적) 쪽에서만 변한다.
 */

export type ItemType =
  | 'FG' // 완제품
  | 'SEMI' // 반제품
  | 'RAW' // 원자재
  | 'PART' // 부품
  | 'PHANTOM' // 가상품
  | 'CONSUMABLE' // 소모품·부자재
  | 'PACKAGING' // 포장재
  | 'BYPRODUCT'; // 부산물·연산품

export type Procurement = 'MAKE' | 'BUY' | 'SUBCON' | 'NONE';

export interface Item {
  /** 품번 (Item Code). 시나리오 안에서 유일하다. */
  id: string;
  name: string;
  type: ItemType;
  procurement: Procurement;
  /** 재고 관리 단위 */
  uom: string;
  /** BUY: 표준 구매단가 / SUBCON: 단위당 외주가공비 (원) */
  price?: number;
  /** 구매 또는 제조 리드타임 (일) */
  leadTime: number;
  safetyStock?: number;
  /** 최소 구매·생산 수량 */
  minOrder?: number;
  /** 구매·생산 배수 (수량 반올림 규칙) */
  multiple?: number;
  lotTracked?: boolean;
  serialTracked?: boolean;
  /** 생산입고 시 LOT 하나에 담는 최대 수량. 넘으면 LOT를 분할한다. */
  lotSize?: number;
  shelfLifeDays?: number;
  spec?: string;
  note?: string;
}

export interface BomLine {
  child: string;
  /** BOM Header 의 기준수량(baseQty)당 소요량 */
  qty: number;
  /** 소요량 단위. 생략하면 하위 품목의 재고 단위. 다르면 단위 환산이 필요하다. */
  uom?: string;
  /** 구성품 스크랩률 (0.05 = 5%) */
  scrap?: number;
  /** 고정 소요량: 생산 수량과 무관하게 오더당 일정량 */
  fixed?: boolean;
  /** 투입 공정 순번 (Routing 의 seq) */
  op?: number;
  optional?: boolean;
  /** 옵션 조건: 해당 옵션 그룹에서 이 값이 선택됐을 때만 유효 */
  option?: { group: string; value: string };
  /** 대체 자재 품번 */
  substitutes?: string[];
  /** (계산용) 대체 자재가 적용된 라인이면 원래 품번 */
  subOf?: string;
  note?: string;
}

export interface Bom {
  parent: string;
  /** 기준 생산 수량 (Base Quantity) */
  baseQty: number;
  revision: string;
  effectiveFrom: string;
  effectiveTo?: string;
  lines: BomLine[];
  /** 부산물·연산품: 기준수량당 산출량 */
  byProducts?: { item: string; qty: number }[];
}

export interface Operation {
  seq: number;
  name: string;
  workCenter: string;
  machine?: string;
  /** 준비시간 (분/오더) */
  setup: number;
  /** 작업시간 (분/단위) */
  run: number;
  /** 대기시간 (분) */
  queue?: number;
  /** 이동시간 (분) */
  move?: number;
  /** 공정 수율 (0.95 = 95%) */
  yield?: number;
  /** 투입 인원 */
  crew?: number;
  /** 품질검사 공정 여부 */
  inspect?: boolean;
  note?: string;
}

export interface Routing {
  item: string;
  ops: Operation[];
}

export interface WorkCenter {
  id: string;
  name: string;
  /** 시간당 노무비 (원/인·시간) */
  laborRate: number;
  /** 시간당 제조간접비 (원/시간) */
  overheadRate: number;
  /** 일 생산능력 (분/일) */
  capacity: number;
}

/** 1 `from` = `factor` `to`. item 이 없으면 모든 품목에 적용되는 일반 환산. */
export interface UomConv {
  item?: string;
  from: string;
  to: string;
  factor: number;
}

export interface StockLot {
  lot: string;
  qty: number;
  supplier?: string;
  /** 입고일 또는 제조일 */
  date: string;
  expiry?: string;
}

export interface Stock {
  item: string;
  onHand: number;
  /** 이미 다른 오더에 예약·할당된 수량 */
  reserved?: number;
  /** 입고 예정량 */
  onOrder?: number;
  lots?: StockLot[];
}

export interface OptionGroup {
  id: string;
  name: string;
  choices: { value: string; label: string }[];
  default: string;
}

export type BomChange =
  | { kind: 'add'; parent: string; line: BomLine }
  | { kind: 'remove'; parent: string; child: string }
  | { kind: 'qty'; parent: string; child: string; qty: number }
  | { kind: 'replace'; parent: string; child: string; by: string };

/** 설계변경 (Engineering Change Order) */
export interface Eco {
  id: string;
  title: string;
  reason: string;
  fromRev: string;
  toRev: string;
  effectiveFrom: string;
  changes: BomChange[];
}

/** 같은 제품을 다른 목적으로 본 구조 (E-BOM, S-BOM 등). M-BOM 은 시나리오 본체다. */
export interface BomView {
  id: 'E' | 'S';
  label: string;
  summary: string;
  root: string;
  /** 이 관점에만 존재하는 품목 (설계 조립 단위, 서비스 키트 등) */
  items: Item[];
  boms: Bom[];
}

export type MfgStrategy = 'MTS' | 'MTO' | 'ATO' | 'ETO' | 'CTO';
export type MfgProcess = 'discrete' | 'process' | 'batch' | 'repetitive' | 'project';

export interface Scenario {
  id: string;
  code: 'A' | 'B' | 'C' | 'D' | 'E' | 'M';
  name: string;
  industry: string;
  summary: string;
  strategy: MfgStrategy;
  process: MfgProcess;
  /** 이 시나리오에서 배우는 것 */
  learn: string[];
  root: string;
  defaultQty: number;
  items: Item[];
  boms: Bom[];
  routings: Routing[];
  workCenters: WorkCenter[];
  conversions: UomConv[];
  stock: Stock[];
  options?: OptionGroup[];
  eco?: Eco;
  views?: BomView[];
}

/* ───────── 학습 콘텐츠 ───────── */

export type StageTab = 'tree' | 'routing' | 'mrp' | 'sim' | 'lot' | 'cost' | 'systems';
export type TreeMode = 'explosion' | 'implosion' | 'flat' | 'compare';
export type OrderMode = 'single' | 'staged';
export type IssueMethod = 'preissue' | 'byop' | 'backflush';
export type CostMode = 'rollup' | 'variance' | 'volume' | 'wip';
export type CompareKind = 'E' | 'S' | 'eco' | 'snapshot';

/**
 * 학습 단계가 화면에 요구하는 상태. 지정한 필드만 바꾸고 나머지는 그대로 둔다.
 */
export interface Scene {
  scenario?: string;
  tab?: StageTab;
  treeMode?: TreeMode;
  /** 트리(품목이 경로마다 반복) / 그래프(품목이 한 번만 나오고 여러 상위와 연결) */
  layout?: 'tree' | 'graph';
  /** 펼칠 깊이. 1이면 단일 레벨 BOM. 생략 시 전체. */
  depth?: number;
  compare?: CompareKind;
  /** 가상품을 건너뛰고 하위 구성품을 상위에 직접 붙여 보여준다 */
  blowPhantom?: boolean;
  /** 옵션형 BOM 에서 선택되지 않은 라인까지 모두 표시 (150% BOM) */
  superBom?: boolean;
  select?: string;
  /** 강조할 품번. 나머지는 흐리게. */
  highlight?: string[];
  highlightTypes?: ItemType[];
  /** 강조할 BOM 레벨 */
  level?: number;
  orderMode?: OrderMode;
  issue?: IssueMethod;
  /** 시뮬레이션 커서: 'start' | 'end' | 이벤트 유형(해당 유형의 첫 이벤트로 이동) */
  simTo?: 'start' | 'end' | MvType;
  usageVar?: number;
  timeVar?: number;
  defects?: number;
  costMode?: CostMode;
  /** 시스템 맵에서 강조할 시스템 */
  system?: SystemId;
  /** 업무 흐름 단계 (1~13) */
  flowStep?: number;
  /** 우측 패널에 띄울 용어 */
  concept?: string;
  /** LOT 추적 방향 */
  trace?: 'forward' | 'backward' | 'both';
  /** LOT 화면에서 불량으로 지정할 LOT 의 품번 (해당 품목의 첫 LOT) */
  defectItem?: string;
}

export interface LessonStep {
  title: string;
  sub: string;
  /** 문단 배열 */
  body: string[];
  /** [항목, 값] 요약 표 */
  facts?: [string, string][];
  /** 사용자가 직접 해 볼 것 */
  tryIt?: string;
  /** 관련 용어 (glossary key) */
  terms?: string[];
  scene: Scene;
}

export type LessonCategory = 'concept' | 'plan' | 'exec' | 'manage' | 'scenario';

export interface Lesson {
  id: string;
  title: string;
  sub: string;
  category: LessonCategory;
  level: 'basic' | 'advanced';
  summary: string;
  steps: LessonStep[];
}

export interface Term {
  key: string;
  ko: string;
  en?: string;
  desc: string;
  /** 헷갈리기 쉬운 점, ERP 별 차이 등 */
  caution?: string;
  related?: string[];
}

export type SystemId = 'PLM' | 'ERP' | 'MES' | 'POP' | 'WMS' | 'QMS';

/** 재고·생산 트랜잭션 유형 */
export type MvType =
  | 'ORDER' // 생산오더 생성
  | 'RESERVE' // 자재 예약·할당
  | 'PO_RECEIPT' // 구매입고
  | 'PICK' // 피킹
  | 'ISSUE' // 자재불출·생산투입
  | 'BACKFLUSH' // 실적 기반 자동불출
  | 'OP_CONFIRM' // 공정 실적 등록 + 공정 이동
  | 'SCRAP' // 불량·폐기
  | 'RETURN' // 자재반납
  | 'RECEIPT' // 생산입고
  | 'SUBCON_ISSUE' // 외주불출
  | 'SUBCON_RECEIPT' // 외주입고
  | 'QC' // 품질검사·재고 상태 변경
  | 'SHIP' // 출고·출하
  | 'ADJUST' // 재고실사 조정
  | 'SETTLE'; // 오더 마감·원가 정산
