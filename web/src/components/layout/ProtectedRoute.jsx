import React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { ShieldOff } from 'lucide-react';
import { PageLoader } from '../ui/States';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { hasUserPermission, getDefaultAppRoute } from '../../config/navigation';

export function ProtectedRoute({ moduleName = '', action = 'read', children }) {
  const { status, user } = useSelector((state) => state.auth);
  const location = useLocation();
  const navigate = useNavigate();

  if (status === 'checking') {
    return <PageLoader label="Verifying your counter session..." />;
  }

  if (status !== 'authenticated' || !user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (moduleName && !hasUserPermission(user, moduleName, action)) {
    const fallbackPath = getDefaultAppRoute(user);
    return (
      <div className="mx-auto max-w-lg py-16 px-4">
        <Card className="p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#FEE2E2] text-[#B91C1C]">
            <ShieldOff className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-[#14181F]">
            Restricted Workspace
          </h2>
          <p className="mt-1.5 text-sm text-[#525866]">
            Your role (<strong>{user.role_name}</strong>) does not have permission to view this section.
          </p>
          <div className="mt-5 flex justify-center">
            <Button onClick={() => navigate(fallbackPath, { replace: true })}>
              Go to Permitted Workspace
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return children;
}
