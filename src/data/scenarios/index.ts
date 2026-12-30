import type { Scenario } from '../../domain/types';
import { pump } from './pump';
import { frame } from './frame';
import { electronics } from './electronics';
import { food } from './food';
import { conveyor } from './conveyor';
import { activeScenario } from '../library';
import { CUSTOM_ID } from './custom';

export const SCENARIOS: Scenario[] = [pump, frame, electronics, food, conveyor];

/** 'custom' 은 사용자가 직접 만드는 BOM 이다. 학습 시나리오 목록에는 넣지 않는다. */
export const scenarioById = (id: string): Scenario => (id === CUSTOM_ID ? activeScenario() : SCENARIOS.find((s) => s.id === id) ?? pump);
