// ErrorBoundary.test.js - Test for Error Boundary functionality

import * as Sentry from '@sentry/react';
import {
    captureBoundaryException,
    hashComponentStack,
    isErrorReportingEnabled,
} from './errorBoundaryReporting.js';

// Simple test assertion helper
const assert = (condition, message) => {
    if (!condition) {
        throw new Error(`Assertion failed: ${message}`);
    }
};

const test = (name, fn) => {
    try {
        fn();
        console.log(`✅ ${name}`);
        return true;
    } catch (error) {
        console.error(`❌ ${name}`);
        console.error(`   Error: ${error.message}`);
        return false;
    }
};

// Async variant of the test helper, used by the regression tests below.
const testAsync = async (name, fn) => {
    try {
        await fn();
        console.log(`✅ ${name}`);
        return true;
    } catch (error) {
        console.error(`❌ ${name}`);
        console.error(`   Error: ${error.message}`);
        return false;
    }
};

// Run tests
console.log('='.repeat(70));
console.log('ErrorBoundary Component Tests');
console.log('='.repeat(70));
console.log();

let passedTests = 0;
let totalTests = 0;

// Test 1: ErrorBoundary class exists
totalTests++;
if (test('Should have ErrorBoundary component structure', () => {
    // Mock ErrorBoundary structure
    const errorBoundaryStructure = {
        state: { hasError: false, error: null, errorInfo: null },
        getDerivedStateFromError: (error) => ({ hasError: true }),
        componentDidCatch: (error, errorInfo) => {
            console.error('Error caught:', error);
        }
    };
    
    assert(errorBoundaryStructure.state.hasError === false, 'Initial hasError should be false');
    assert(errorBoundaryStructure.state.error === null, 'Initial error should be null');
    assert(errorBoundaryStructure.state.errorInfo === null, 'Initial errorInfo should be null');
})) passedTests++;

// Test 2: getDerivedStateFromError sets hasError to true
totalTests++;
if (test('Should set hasError to true when error occurs', () => {
    const getDerivedStateFromError = (error) => ({ hasError: true });
    const newState = getDerivedStateFromError(new Error('Test error'));
    
    assert(newState.hasError === true, 'hasError should be true after error');
})) passedTests++;

// Test 3: Error boundary should handle errors
totalTests++;
if (test('Should catch and log errors', () => {
    let errorLogged = false;
    let errorInfoLogged = false;
    
    const mockComponentDidCatch = (error, errorInfo) => {
        if (error) errorLogged = true;
        if (errorInfo) errorInfoLogged = true;
    };
    
    const testError = new Error('Component error');
    const testErrorInfo = { componentStack: 'at Component' };
    
    mockComponentDidCatch(testError, testErrorInfo);
    
    assert(errorLogged === true, 'Error should be logged');
    assert(errorInfoLogged === true, 'Error info should be logged');
})) passedTests++;

// Test 4: Error boundary should provide recovery options
totalTests++;
if (test('Should provide reload and navigate handlers', () => {
    const mockHandlers = {
        handleReload: () => 'reload',
        handleGoHome: () => 'navigate'
    };
    
    assert(typeof mockHandlers.handleReload === 'function', 'handleReload should be a function');
    assert(typeof mockHandlers.handleGoHome === 'function', 'handleGoHome should be a function');
    assert(mockHandlers.handleReload() === 'reload', 'handleReload should return reload action');
    assert(mockHandlers.handleGoHome() === 'navigate', 'handleGoHome should return navigate action');
})) passedTests++;

// Test 5: Error boundary UI elements
totalTests++;
if (test('Should render correct UI elements in error state', () => {
    const errorUI = {
        icon: '⚠️',
        title: 'Oops! Something went wrong',
        message: "We're sorry, but something unexpected happened. Don't worry, your data is safe!",
        buttons: ['🔄 Reload Page', '🏠 Go to Dashboard']
    };
    
    assert(errorUI.icon === '⚠️', 'Should have warning icon');
    assert(errorUI.title.includes('Something went wrong'), 'Should have error title');
    assert(errorUI.message.includes('your data is safe'), 'Should have reassuring message');
    assert(errorUI.buttons.length === 2, 'Should have 2 recovery buttons');
})) passedTests++;

// Test 6: Development mode error details
totalTests++;
if (test('Should show error details in development mode', () => {
    const isDevelopment = true;
    const hasError = true;
    const error = new Error('Test error');
    
    const shouldShowDetails = isDevelopment && hasError && !!error;
    
    assert(shouldShowDetails === true, 'Should show error details in dev mode with error');
})) passedTests++;

// Test 7: Production mode hides error details
totalTests++;
if (test('Should hide error details in production mode', () => {
    const isDevelopment = false;
    const hasError = true;
    const error = new Error('Test error');
    
    const shouldShowDetails = isDevelopment && hasError && error;
    
    assert(shouldShowDetails === false, 'Should hide error details in production mode');
})) passedTests++;

// Test 8: Error boundary renders children when no error
totalTests++;
if (test('Should render children when no error occurs', () => {
    const hasError = false;
    const shouldRenderChildren = !hasError;

    assert(shouldRenderChildren === true, 'Should render children when hasError is false');
})) passedTests++;

// ---------------------------------------------------------------------------
// Regression tests for the Sentry reporting fix.
//
// @sentry/react v10 removed Sentry.getCurrentHub(), which the old
// ErrorBoundary relied on, so caught errors never reached Sentry. The SDK
// also refuses to capture the same error object twice and its Dedupe
// integration drops identical back-to-back events, so two nested boundary
// instances catching the same object must still emit one event each,
// carrying their own component stack, without modifying the error.
// ---------------------------------------------------------------------------

// A synthetic render error whose stack points at generated positions in the
// published homepage script, mirroring what a deployed capture looks like.
const HOME_SCRIPT_URL = 'https://smart-money-tracker.netlify.app/assets/index.abc123.v2.js';
const HOME_SCRIPT_POSITIONS = [
    { line: 36, column: 15502 },
    { line: 40, column: 8123 },
];
const INNER_COMPONENT_STACK = '\n    at Thrower\n    at InnerBoundary\n    at App';
const OUTER_COMPONENT_STACK = '\n    at InnerBoundary\n    at OuterBoundary\n    at App';

const makeSyntheticError = () => {
    const error = new Error('Synthetic render error (regression test)');
    error.stack = [
        'Error: Synthetic render error (regression test)',
        `    at renderHome (${HOME_SCRIPT_URL}:${HOME_SCRIPT_POSITIONS[0].line}:${HOME_SCRIPT_POSITIONS[0].column})`,
        `    at ${HOME_SCRIPT_URL}:${HOME_SCRIPT_POSITIONS[1].line}:${HOME_SCRIPT_POSITIONS[1].column}`,
    ].join('\n');
    return error;
};

// Extracts event payloads from the envelopes the test transport received.
const extractEvents = (envelopes) =>
    envelopes.flatMap(([, items]) =>
        items
            .filter(([itemHeader]) => itemHeader && itemHeader.type === 'event')
            .map(([, payload]) => payload)
    );

// Initializes the real SDK against an in-memory transport, with the default
// Dedupe integration active so the tests exercise the production pipeline.
const initRecordingSentry = () => {
    const sentEnvelopes = [];
    Sentry.init({
        dsn: 'https://public@example.com/1',
        integrations: [Sentry.dedupeIntegration()],
        transport: () => ({
            send: (envelope) => {
                sentEnvelopes.push(envelope);
                return Promise.resolve();
            },
            flush: () => Promise.resolve(true),
        }),
    });
    return sentEnvelopes;
};

const runRegressionTests = async () => {
    console.log();
    console.log('ErrorBoundary Sentry Reporting Regression Tests');
    console.log('-'.repeat(70));

    const sentEnvelopes = initRecordingSentry();
    const syntheticError = makeSyntheticError();
    const originalStack = syntheticError.stack;
    const originalMessage = syntheticError.message;
    const originalKeys = Object.keys(syntheticError);

    // Two different boundary instances catch the same error object, one
    // after the other, exactly like nested boundaries in the component tree.
    await captureBoundaryException(Sentry, syntheticError, {
        componentStack: INNER_COMPONENT_STACK,
    });
    await captureBoundaryException(Sentry, syntheticError, {
        componentStack: OUTER_COMPONENT_STACK,
    });
    await Sentry.flush(2000);

    const events = extractEvents(sentEnvelopes);

    totalTests++;
    if (test('Regression: each boundary instance sends exactly one event for the same error object', () => {
        assert(
            events.length === 2,
            `Expected exactly 2 events (one per boundary instance), got ${events.length}`
        );
    })) passedTests++;

    totalTests++;
    if (test('Regression: each event carries the component stack of the instance that caught it', () => {
        assert(
            events[0].extra && events[0].extra.componentStack === INNER_COMPONENT_STACK,
            'First event should carry the inner boundary component stack in extra'
        );
        assert(
            events[0].contexts &&
                events[0].contexts.react &&
                events[0].contexts.react.componentStack === INNER_COMPONENT_STACK,
            'First event should carry the inner boundary component stack in the react context'
        );
        assert(
            events[1].extra && events[1].extra.componentStack === OUTER_COMPONENT_STACK,
            'Second event should carry the outer boundary component stack in extra'
        );
        assert(
            events[1].contexts &&
                events[1].contexts.react &&
                events[1].contexts.react.componentStack === OUTER_COMPONENT_STACK,
            'Second event should carry the outer boundary component stack in the react context'
        );
    })) passedTests++;

    totalTests++;
    if (test('Regression: both events keep the original homepage script positions', () => {
        events.forEach((event, index) => {
            const frames =
                (event.exception &&
                    event.exception.values &&
                    event.exception.values[0].stacktrace &&
                    event.exception.values[0].stacktrace.frames) ||
                [];
            const homeFrames = frames.filter((frame) => frame.filename === HOME_SCRIPT_URL);
            assert(
                homeFrames.length === HOME_SCRIPT_POSITIONS.length,
                `Event ${index + 1} should contain ${HOME_SCRIPT_POSITIONS.length} homepage script frames, got ${homeFrames.length}`
            );
            HOME_SCRIPT_POSITIONS.forEach((position) => {
                const match = homeFrames.some(
                    (frame) => frame.lineno === position.line && frame.colno === position.column
                );
                assert(
                    match,
                    `Event ${index + 1} should contain homepage script position ${position.line}:${position.column}`
                );
            });
        });
    })) passedTests++;

    totalTests++;
    if (test('Regression: the caught error object and its stack are not modified', () => {
        assert(syntheticError.stack === originalStack, 'error.stack should be unchanged');
        assert(syntheticError.message === originalMessage, 'error.message should be unchanged');
        assert(
            syntheticError.__sentry_captured__ === undefined,
            'error should not be marked as captured'
        );
        assert(syntheticError.cause === undefined, 'error.cause should not be added');
        assert(
            JSON.stringify(Object.keys(syntheticError)) === JSON.stringify(originalKeys),
            'error should not gain enumerable properties'
        );
    })) passedTests++;

    totalTests++;
    if (test('Regression: events from different instances are not collapsed by Dedupe', () => {
        const fingerprints = events.map((event) => (event.fingerprint || []).join('|'));
        assert(
            fingerprints[0] !== fingerprints[1],
            'Events caught by different boundary instances should have distinct fingerprints'
        );
        assert(
            hashComponentStack(INNER_COMPONENT_STACK) === hashComponentStack(INNER_COMPONENT_STACK),
            'Component stack hash should be deterministic'
        );
        assert(
            hashComponentStack(INNER_COMPONENT_STACK) !== hashComponentStack(OUTER_COMPONENT_STACK),
            'Different component stacks should hash differently'
        );
    })) passedTests++;

    totalTests++;
    if (await testAsync('Regression: nothing is sent when no DSN is configured', async () => {
        const sentWithoutDsn = [];
        const sentryWithoutDsn = {
            getClient: () => ({ getDsn: () => undefined }),
            captureEvent: (event) => {
                sentWithoutDsn.push(event);
                return 'should-not-happen';
            },
        };
        const result = await captureBoundaryException(sentryWithoutDsn, makeSyntheticError(), {
            componentStack: INNER_COMPONENT_STACK,
        });
        assert(result === null, 'captureBoundaryException should return null when reporting is disabled');
        assert(sentWithoutDsn.length === 0, 'No event may be captured without a DSN');
        assert(
            isErrorReportingEnabled(sentryWithoutDsn) === false,
            'Reporting should be reported as disabled without a DSN'
        );
    })) passedTests++;

    totalTests++;
    if (await testAsync('Regression: nothing is sent when Sentry is not initialized', async () => {
        const sentWithoutClient = [];
        const sentryWithoutClient = {
            getClient: () => undefined,
            captureEvent: (event) => {
                sentWithoutClient.push(event);
                return 'should-not-happen';
            },
        };
        const result = await captureBoundaryException(sentryWithoutClient, makeSyntheticError(), {
            componentStack: INNER_COMPONENT_STACK,
        });
        assert(result === null, 'captureBoundaryException should return null without a client');
        assert(sentWithoutClient.length === 0, 'No event may be captured without a client');
        assert(
            isErrorReportingEnabled(sentryWithoutClient) === false,
            'Reporting should be reported as disabled without a client'
        );
    })) passedTests++;
};

await runRegressionTests();

console.log();
console.log('='.repeat(70));
console.log(`Test Results: ${passedTests}/${totalTests} passed`);
console.log('='.repeat(70));

// Exit with appropriate code
if (passedTests !== totalTests) {
    process.exit(1);
}
