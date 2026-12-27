import { createNativeStackNavigator } from '@react-navigation/native-stack';
import EmployeeDashboardScreen from '../screens/employee/EmployeeDashboardScreen';
import AssistantScreen from '../screens/AssistantScreen';
import EmployeeOnboardingListScreen from '../screens/employee/EmployeeOnboardingListScreen';
import EmployeeOnboardingWizardScreen from '../screens/employee/EmployeeOnboardingWizardScreen';
import CaptureVisitScreen from '../screens/employee/CaptureVisitScreen';
import { useStackOptions } from './screenOptions';
import { useLanguage } from '../lib/language-context';
import { fieldText } from '../lib/field/field-hindi';
import { onboardingText } from '../lib/onboarding-hindi';

export type EmployeeStackParamList = {
  EmployeeDashboard: undefined;
  Assistant: undefined;
  EmployeeOnboardingList: undefined;
  CaptureVisit: undefined;
  EmployeeOnboardingWizard: { applicationId: string };
};

const Stack = createNativeStackNavigator<EmployeeStackParamList>();

/** Separate employee shell. It is mounted only for a verified FIELD_EXECUTIVE/EMPLOYEE session. */
export default function EmployeeNavigator() {
  const stackOptions = useStackOptions();
  const { t } = useLanguage();
  return (
    <Stack.Navigator screenOptions={stackOptions}>
      <Stack.Screen
        name="EmployeeDashboard"
        component={EmployeeDashboardScreen}
        options={{ title: t.employeeDashboardNavTitle }}
      />
      <Stack.Screen name="Assistant" component={AssistantScreen} options={{ title: 'FastQue Assistant' }} />
      <Stack.Screen name="EmployeeOnboardingList" component={EmployeeOnboardingListScreen} options={{ title: fieldText('Salon Onboarding') }} />
      <Stack.Screen name="EmployeeOnboardingWizard" component={EmployeeOnboardingWizardScreen} options={{ title: onboardingText('Onboarding') }} />
      <Stack.Screen name="CaptureVisit" component={CaptureVisitScreen} options={{ title: fieldText('Capture Salon Visit') }} />
    </Stack.Navigator>
  );
}
