import { setupZoneTestEnv } from 'jest-preset-angular/setup-env/zone';
import '@testing-library/jest-dom';
import './test/mocks/three';
import './test/mocks/dom';

setupZoneTestEnv();
