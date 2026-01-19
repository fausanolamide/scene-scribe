import { ProtectedRoute } from '@/components/ProtectedRoute';
import { AssetLibrary as AssetLibraryComponent } from '@/components/AssetLibrary';
import { FolderOpen } from 'lucide-react';

function AssetLibraryContent() {
  return (
    <div className="container mx-auto p-6">
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2 bg-primary/10 rounded-lg">
            <FolderOpen className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold">Asset Library</h1>
            <p className="text-muted-foreground">
              Manage all your uploaded assets in one place
            </p>
          </div>
        </div>
      </div>

      <AssetLibraryComponent />
    </div>
  );
}

export default function AssetLibrary() {
  return (
    <ProtectedRoute loadingText="Loading asset library...">
      <AssetLibraryContent />
    </ProtectedRoute>
  );
}
